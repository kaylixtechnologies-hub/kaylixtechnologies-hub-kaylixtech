===============================================================================
  KAYLIX TECHNOLOGIES — PRIVATE LICENSE GENERATOR FOLDER (gen_file)
  Product:   KaylixSoft AuthShield Pro (Commercial Setup v3.1.4 / Core v3.3.1)
  Publisher: Kaylix Technologies (+2348060395329)
  Website:   http://kaylixtechnologies.onrender.com
===============================================================================

CONFIDENTIAL — PERSONAL PUBLISHER USE ONLY
------------------------------------------
KEEP THIS "gen_file" FOLDER PRIVATE ON YOUR OWN PC.
Never copy "gen_file" onto customer PCs. Only distribute the "final_app" folder
(KaylixSoft_AuthShieldTM_PRO_3.1.4-Setup.exe + Readme.txt) to your clients.
This folder is automatically excluded from all commercial setup builds.

FILES INSIDE gen_file
---------------------
1. KaylixSoft_AuthShield_License_Generator.html
   Double-click to open directly in Chrome, Edge, or Firefox — works 100%
   OFFLINE with zero internet or server required.
   - Generate signed HMAC-SHA256 license keys (TRAL / BASC / STND / PROF / ENTR)
   - Bind keys to a client's System Hardware ID (shown in Step 1 of Setup.exe)
     or issue Universal keys
   - Generate Multi-Branch HQ Master Network IDs (KXS-HQ-XXXX-XXXX)
   - Copy formatted WhatsApp/Email Activation Certificates or download
     ready-to-drop license.json files
   - Verify any key's cryptographic signature offline
   - Maintain a local browser ledger and export to CSV

2. generate-license-cli.mjs
   Optional zero-dependency Node.js command-line generator for bulk scripting:
     node gen_file/generate-license-cli.mjs --plan PROF --business "Apex Gym" --days 365
     node gen_file/generate-license-cli.mjs --plan ENTR --business "Elite Club" --hwid SYS-HW-A1B2-C3D4 --perpetual --hq --out license.json
     node gen_file/generate-license-cli.mjs --verify PROF-XXXX-XXXX-CHK4

LIVE WEBAPP LICENSE GENERATOR
-----------------------------
When your AuthShield Admin Console is running, you can also open the synced
SQLite-backed License Generator Webapp at:
  http://localhost:3000/license-generator
