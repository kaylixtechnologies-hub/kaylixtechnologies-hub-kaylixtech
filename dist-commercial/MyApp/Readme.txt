===============================================================================
  KAYLIXSOFT AUTHSHIELD GYMNASTIC PRO v3.3.1 — COMMERCIAL SETUP (MyApp)
  Publisher: Kaylix Technologies (+2348060395329)
  Website:   http://kaylixtechnologies.onrender.com
===============================================================================

PACKAGE CONTENTS (MyApp)
------------------------
1. KAYLIXSOFT_AUTHSHIELD_GYMNASTIC_PRO_3.3.1_SETUP.cmd
   Complete Single-File Windows 10/11 Commercial Setup Wizard.
   Includes the 4-step Graphical Setup Interface:
     Step 1: Software Info & License Choice (auto-detects existing license & Hardware ID)
     Step 2: License Agreement & Warranty (Kaylix Technologies EULA)
     Step 3: License Confirmation & Registration (License Key, HQ Network ID, or 14-Day Trial)
     Step 4: Automated Install & Launch

2. AuthShield-Setup-v3.3.1.iss
   Inno Setup 6 project script to compile a digitally signed .EXE installer wrapper.

3. SHA256SUMS.txt
   Cryptographic integrity checksums for verification prior to deployment.

QUICK INSTALLATION (BLANK WINDOWS 10 / 11 PC)
---------------------------------------------
1. Double-click "KAYLIXSOFT_AUTHSHIELD_GYMNASTIC_PRO_3.3.1_SETUP.cmd" (accept the Administrator UAC prompt).
2. Review Software Info & choose your Licensing Mode:
   - Use Existing Installed License (preserves database, members, biometrics & branches)
   - Enter / Activate a New License Key (BASC / STND / PROF / ENTR) or HQ Master Network ID
   - Start 14-Day Free Trial Evaluation
3. Accept the Kaylix Technologies License Agreement & Warranty.
4. Confirm registration details and click "Install & Launch".
5. Missing software is automatically downloaded & installed over HTTPS:
   - Microsoft Visual C++ 2015-2022 Redistributable (x64)
   - Node.js 22 LTS (x64) & npm runtime packages
   - Chromium / Microsoft Edge Kiosk Browser
   - Optional ngrok v3 Remote Monitoring Tunnel Agent

DEFAULT ENDPOINTS AFTER INSTALLATION
------------------------------------
- Organization:      KaylixSoft Fitness Group
- License Tier:      Professional
- Admin Console:     http://localhost:3000
- Staff Portal:      http://localhost:3000/staff
- Install Folder:    C:\Program Files\KaylixSoft\AuthShield
- Setup Log:         %TEMP%\AuthShield-Setup.log

UNINSTALL / RESET
-----------------
You can uninstall or reset an existing version either from Step 1 of the Setup Wizard
("Uninstall / Reset Existing Version") or from Windows Apps & Features. Member databases
in data\authshield.db are preserved safely unless explicitly reset.

SUPPORT & LICENSING
-------------------
Kaylix Technologies
Phone / WhatsApp: +2348060395329
Web Portal:       http://kaylixtechnologies.onrender.com
