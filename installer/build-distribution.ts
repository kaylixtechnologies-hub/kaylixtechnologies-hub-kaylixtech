import fs from 'fs';
import path from 'path';
import {
  COMMERCIAL_APP_VERSION,
  COMMERCIAL_EXE_FILENAME,
  buildMyAppDistributionFolder,
} from '../server/installerBuilder.ts';

const rootDir = process.cwd();
const result = buildMyAppDistributionFolder(rootDir, {
  licenseTier: 'Professional',
  port: 3000,
  installDir: 'C:\\Program Files\\KaylixSoft\\AuthShield',
  organizationName: 'KaylixSoft Fitness Group',
  includeNgrok: true,
  includeKioskShortcut: true,
  appVersion: COMMERCIAL_APP_VERSION,
});

// Mirror clean final_app distribution into dist-commercial/final_app as well
const mirrorDir = path.resolve(rootDir, 'dist-commercial', 'final_app');
fs.mkdirSync(mirrorDir, { recursive: true });
for (const name of [COMMERCIAL_EXE_FILENAME, 'Readme.txt']) {
  const src = path.resolve(rootDir, 'final_app', name);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(mirrorDir, name));
  }
}

const v = result.pe32Validation;
console.log('=========================================================================');
console.log(`Built Commercial PE32+ Setup Package (${result.bundledProjectFiles} embedded app files)`);
console.log('=========================================================================');
console.log(`Client Folder (/final_app):`);
console.log(` - final_app/${COMMERCIAL_EXE_FILENAME} (${(v.totalBytes / 1024).toFixed(1)} KB)`);
console.log(` - final_app/Readme.txt`);
console.log(`PE32+ Integrity Validation: ${v.valid ? 'PASSED' : 'FAILED'}`);
console.log(
  ` - Arch: ${v.architecture} | Subsystem: ${v.subsystem} | Magic: ${v.peMagic} | Sections: ${v.sectionCount}`
);
console.log(
  ` - PE Checksum: ${v.checksumStored} (Match: ${v.checksumMatch}) | Imports: ${v.hasImportTable} | UAC Manifest: ${v.hasUacManifest} | Overlay ZIP: ${v.overlayZipValid}`
);
console.log(` - SHA-256: ${v.sha256}`);
console.log(`Full Suite Folder (/${result.folderPath}):`);
for (const art of result.artifacts) {
  console.log(
    ` - ${art.relativePath} (${(art.sizeBytes / 1024).toFixed(1)} KB, SHA256=${art.sha256.slice(0, 16)}...)`
  );
}
