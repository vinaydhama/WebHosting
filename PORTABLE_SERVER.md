# Move the Manager Portal to another computer

1. Copy this entire **EejoManagerPortal** folder, including **_server**, to the other computer. No parent-project files or installed timer libraries are needed.
2. Install **Python 3.10 or later**. No pip packages are required for this server.
3. On Windows, double-click [StartPortal.bat](StartPortal.bat). On other systems, run `python3 ServeManagerPortal.py` from this folder.
4. On the new server computer, create the first manager account either at **http://localhost:8080/login** (account creation is refused from any other address, including the computer's own LAN IP) or from a terminal in this folder: `python ServeManagerPortal.py --create-account USERNAME` (hidden password prompt). Restart the server afterwards if it was already running.
5. From other devices on the same trusted network, open **http://NEW-COMPUTER-IP:8080/login**. Use the new computer's IPv4 address, not the old computer's address. Allow inbound TCP port 8080/Python on the private network if the firewall blocks it. Keep the server window open.

Default: all network interfaces, port **8080**. To use a different port, run `python ServeManagerPortal.py --port 8081`. To accept connections only from this computer, use `--host 127.0.0.1`. Do not run both the old and portable launchers on the same port.

## Portable data and login

- The web root is this folder, calculated from the launcher's location; no machine-specific path is embedded.
- The manager login is created in **_server/state/WebServerAuth.json**, under this folder. It is not served over HTTP. No existing parent-project credentials are copied by this packaging change.
- Copying this folder later, after account creation, also copies its login configuration. To start fresh on another computer, stop the server and exclude **_server/state** from that copy. Never publish this folder or its backups publicly.
- Cloud meet mirrors are saved under **Data/Heat** inside this folder. Existing data in that directory will also be copied; review it for sensitive information before transferring it.
- Sessions are in memory: users sign in again after a restart.

## Drive rescanning and online services

The portable server includes login, the portal pages, the local JSON mirror endpoint and the **/_drive_image** endpoint used for existing Drive receipt scans. No separate Eejo timer process is needed for these features.

The server needs internet access to Google Drive. The browser needs access to Firebase, the OCR engine CDN and language downloads. Private Drive files still require a separately authorized backend integration; this server does not inherit your browser's Google login or bypass sharing restrictions. Do not make sensitive receipt files public just to enable OCR.

Firebase writes remain subject to the deployed database's security rules; the local manager login is not Firebase authentication. Public registration continues using its configured external Apps Script deployment. Live board and timer operations still require the separate timer/REST services and hardware.

This HTTP server is intended for a **trusted private LAN**, not public internet hosting. Login and payment data are not encrypted over HTTP. Use a properly configured HTTPS reverse proxy and appropriate authorization for untrusted networks; do not port-forward this server to the internet.