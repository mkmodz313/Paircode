const express = require('express');
const { 
    default: makeWASocket, 
    useMultiFileAuthState, 
    delay, 
    makeCacheableSignalKeyStore,
    DisconnectReason
} = require("@whiskeysockets/baileys");
const pino = require("pino");
const fs = require("fs-extra");
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Frontend HTML Page
app.get('/', (req, res) => {
    res.send(`
    <!DOCTYPE html>
    <html>
    <head>
        <title>Knight Session Generator</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>
            body { font-family: 'Arial', sans-serif; background: #0f172a; color: white; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; }
            .card { background: #1e293b; padding: 30px; border-radius: 12px; box-shadow: 0 10px 20px rgba(0,0,0,0.3); width: 100%; max-width: 400px; text-align: center; }
            h2 { color: #22c55e; }
            input { width: 100%; padding: 12px; margin: 15px 0; border-radius: 6px; border: 1px solid #334155; background: #0f172a; color: white; box-sizing: border-box; }
            button { width: 100%; padding: 12px; background: #22c55e; border: none; color: white; font-weight: bold; border-radius: 6px; cursor: pointer; }
            #pairCode { font-size: 24px; color: #facc15; margin-top: 20px; font-weight: bold; letter-spacing: 3px; }
            .status { margin-top: 15px; font-size: 14px; color: #94a3b8; }
        </style>
    </head>
    <body>
        <div class="card">
            <h2>WhatsApp Session</h2>
            <p>Enter number with country code (e.g. 92333xxx)</p>
            <input type="number" id="number" placeholder="923331234567">
            <button onclick="getPairCode()">Get Pairing Code</button>
            <div id="pairCode"></div>
            <div id="status" class="status"></div>
        </div>

        <script>
            async function getPairCode() {
                const num = document.getElementById('number').value;
                const status = document.getElementById('status');
                const codeDiv = document.getElementById('pairCode');
                
                if(!num) return alert("Please enter number!");
                
                status.innerText = "Requesting code... Please wait";
                codeDiv.innerText = "";

                try {
                    const res = await fetch('/code?number=' + num);
                    const data = await res.json();
                    if(data.code) {
                        codeDiv.innerText = data.code;
                        status.innerText = "Now open WhatsApp > Linked Devices > Link with Phone Number and enter this code.";
                    } else {
                        status.innerText = "Error: " + data.error;
                    }
                } catch(e) {
                    status.innerText = "Server Error!";
                }
            }
        </script>
    </body>
    </html>
    `);
});

// WhatsApp Logic
app.get('/code', async (req, res) => {
    let number = req.query.number;
    if (!number) return res.json({ error: "No number" });

    const sessionDir = path.join(__dirname, 'sessions', number);
    if (fs.existsSync(sessionDir)) fs.removeSync(sessionDir);

    const { state, saveCreds } = await useMultiFileAuthState(sessionDir);

    try {
        const sock = makeWASocket({
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "fatal" })),
            },
            printQRInTerminal: false,
            logger: pino({ level: "fatal" }),
            browser: ["Chrome (Linux)", "", ""]
        });

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect } = update;
            if (connection === 'open') {
                await delay(5000);
                const creds = JSON.parse(fs.readFileSync(path.join(sessionDir, 'creds.json')));
                const sessionID = Buffer.from(JSON.stringify(creds)).toString('base64');
                
                // User ko WhatsApp par session bhejna
                await sock.sendMessage(sock.user.id, { 
                    text: `*SUCCESSFULLY CONNECTED!*\n\n*Session ID:* \n${sessionID}\n\n_Do not share this code with anyone!_` 
                });

                console.log(`Session generated for: ${number}`);
                await delay(2000);
                fs.removeSync(sessionDir); // Cleanup
            }
            if (connection === 'close') {
                const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
                if (!shouldReconnect) fs.removeSync(sessionDir);
            }
        });

        if (!sock.authState.creds.registered) {
            await delay(1500);
            const code = await sock.requestPairingCode(number);
            res.json({ code: code });
        }
    } catch (err) {
        res.json({ error: "Service Unavailable" });
    }
});

app.listen(PORT, () => console.log(`Server live on port ${PORT}`));
