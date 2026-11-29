import crypto from 'crypto';
import zlib from 'zlib';

export interface ZipEntrySpec {
  relPath: string;
  data: Buffer;
}

export interface Pe32ValidationReport {
  valid: boolean;
  architecture: string;
  subsystem: string;
  peMagic: string;
  sectionCount: number;
  checksumStored: string;
  checksumComputed: string;
  checksumMatch: boolean;
  hasImportTable: boolean;
  hasUacManifest: boolean;
  overlayZipOffset: number;
  overlayZipValid: boolean;
  totalBytes: number;
  sha256: string;
  errors: string[];
}

// ============================================================================
// Pure Node.js CRC32 + Offset-Aware PKZIP Builder (Supports PE32+ SFX Overlay)
// ============================================================================
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Builds a standards-compliant PKZIP buffer whose Central Directory & EOCD offsets
 * account for a prepended PE32+ executable stub (`baseFileOffset` bytes).
 * This allows Windows .NET System.IO.Compression.ZipFile, Python zipfile, 7-Zip,
 * and unzip to open and verify the self-extracting .exe directly.
 */
export function buildOffsetAwareZip(entries: ZipEntrySpec[], baseFileOffset = 0): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = baseFileOffset;

  for (const entry of entries) {
    const normalizedPath = entry.relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(normalizedPath, 'utf8');
    const uncompressed = entry.data;
    const compressed = zlib.deflateRawSync(uncompressed, { level: 6 });
    const crc = crc32(uncompressed);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x5821, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5821, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(localOffset >>> 0, 42);

    centralParts.push(centralHeader, nameBuf);
    localOffset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(localOffset >>> 0, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function alignUp(value: number, alignment: number): number {
  return Math.ceil(value / alignment) * alignment;
}

function toUtf16LeZ(str: string): Buffer {
  return Buffer.from(`${str}\0`, 'utf16le');
}

function toAsciiZ(str: string): Buffer {
  return Buffer.from(`${str}\0`, 'ascii');
}

/**
 * Official Microsoft PE32+ Checksum algorithm (equivalent to imagehlp!CheckSumMappedFile).
 */
export function computePeChecksum(buffer: Buffer, checksumFieldOffset: number): number {
  let sum = 0;
  const len = buffer.length;
  for (let i = 0; i < len; i += 2) {
    if (i === checksumFieldOffset || i === checksumFieldOffset + 2) continue;
    const word = i + 1 < len ? buffer.readUInt16LE(i) : buffer[i];
    sum += word;
    sum = (sum & 0xffff) + (sum >>> 16);
  }
  sum = (sum & 0xffff) + (sum >>> 16);
  return ((sum + len) >>> 0);
}

// ============================================================================
// Resource Section (.rsrc) Builder: Embeds Windows 10/11 UAC Manifest XML
// ============================================================================
function buildManifestResourceSection(rsrcRva: number, appVersion: string): Buffer {
  const manifestXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity
    version="${appVersion}.0"
    processorArchitecture="amd64"
    name="KaylixTechnologies.AuthShield.CommercialSetup"
    type="win32"
  />
  <description>KaylixSoft AuthShield Pro Commercial Setup Wizard</description>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security>
      <requestedPrivileges>
        <requestedExecutionLevel level="requireAdministrator" uiAccess="false" />
      </requestedPrivileges>
    </security>
  </trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application>
      <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}" />
      <supportedOS Id="{1f676c76-80e1-4239-95bb-83d0f6d0da78}" />
      <supportedOS Id="{4a2f28e3-53b9-4441-ba9c-d69d4a4a6e38}" />
    </application>
  </compatibility>
  <application xmlns="urn:schemas-microsoft-com:asm.v3">
    <windowsSettings>
      <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
    </windowsSettings>
  </application>
</assembly>
`;
  const xmlBuf = Buffer.from(manifestXml, 'utf8');

  // 3 directory levels: Type(24 = RT_MANIFEST) -> Name(1) -> Lang(0x0409) -> DataEntry(16B) -> XML
  // Each directory table = 16B header + 1 * 8B entry = 24 bytes
  const dir1Offset = 0;
  const dir2Offset = 24;
  const dir3Offset = 48;
  const dataEntryOffset = 72;
  const xmlDataOffset = 88;

  const rsrc = Buffer.alloc(xmlDataOffset + xmlBuf.length);

  // Level 1: Type Directory (ID 24 = RT_MANIFEST)
  rsrc.writeUInt16LE(1, dir1Offset + 14); // NumberOfIdEntries = 1
  rsrc.writeUInt32LE(24, dir1Offset + 16); // RT_MANIFEST
  rsrc.writeUInt32LE((0x80000000 | dir2Offset) >>> 0, dir1Offset + 20); // Subdirectory

  // Level 2: Name Directory (ID 1 = CREATEPROCESS_MANIFEST_RESOURCE_ID)
  rsrc.writeUInt16LE(1, dir2Offset + 14);
  rsrc.writeUInt32LE(1, dir2Offset + 16);
  rsrc.writeUInt32LE((0x80000000 | dir3Offset) >>> 0, dir2Offset + 20);

  // Level 3: Language Directory (ID 0x0409 = en-US)
  rsrc.writeUInt16LE(1, dir3Offset + 14);
  rsrc.writeUInt32LE(0x0409, dir3Offset + 16);
  rsrc.writeUInt32LE(dataEntryOffset, dir3Offset + 20); // Data entry (high bit 0)

  // IMAGE_RESOURCE_DATA_ENTRY (16 bytes)
  rsrc.writeUInt32LE(rsrcRva + xmlDataOffset, dataEntryOffset + 0); // OffsetToData (RVA!)
  rsrc.writeUInt32LE(xmlBuf.length, dataEntryOffset + 4); // Size
  rsrc.writeUInt32LE(65001, dataEntryOffset + 8); // CodePage UTF-8
  rsrc.writeUInt32LE(0, dataEntryOffset + 12); // Reserved

  xmlBuf.copy(rsrc, xmlDataOffset);
  return rsrc;
}

// ============================================================================
// .rdata Builder: Import Tables (KERNEL32.dll + SHELL32.dll) & UTF-16LE Strings
// ============================================================================
interface RdataLayout {
  buffer: Buffer;
  importDirRva: number;
  importDirSize: number;
  iatRva: number;
  iatSize: number;
  iatGetModuleFileNameW: number;
  iatExitProcess: number;
  iatShellExecuteW: number;
  strOpenRva: number;
  strPowershellRva: number;
  strPrefixRva: number;
  strSuffixRva: number;
}

function buildRdataSection(rdataRva: number): RdataLayout {
  const parts: Buffer[] = [];
  let cursor = 0;

  const alloc = (buf: Buffer, align = 1): number => {
    const pad = (align - (cursor % align)) % align;
    if (pad > 0) {
      parts.push(Buffer.alloc(pad));
      cursor += pad;
    }
    const rva = rdataRva + cursor;
    parts.push(buf);
    cursor += buf.length;
    return rva;
  };

  // Reserve IAT block at offset 0 (8-byte aligned):
  // [0] GetModuleFileNameW, [1] ExitProcess, [2] 0, [3] ShellExecuteW, [4] 0 -> 40 bytes
  const iatBuf = Buffer.alloc(40);
  const iatRva = alloc(iatBuf, 8);
  const iatGetModuleFileNameW = iatRva + 0;
  const iatExitProcess = iatRva + 8;
  const iatShellExecuteW = iatRva + 24;

  // Reserve Import Directory Table (3 descriptors * 20 bytes = 60 bytes: KERNEL32, SHELL32, NULL)
  const idtBuf = Buffer.alloc(60);
  const importDirRva = alloc(idtBuf, 4);

  // Reserve Import Lookup Tables (same 40-byte layout as IAT)
  const iltBuf = Buffer.alloc(40);
  const iltRva = alloc(iltBuf, 8);

  // Hint/Name Entries (2-byte Hint + ASCIIZ, 2-byte aligned)
  const makeHintName = (name: string) => {
    const b = Buffer.alloc(2 + name.length + 1);
    b.writeUInt16LE(0, 0);
    b.write(name, 2, 'ascii');
    return b;
  };
  const hnGetModRva = alloc(makeHintName('GetModuleFileNameW'), 2);
  const hnExitProcRva = alloc(makeHintName('ExitProcess'), 2);
  const hnShellExecRva = alloc(makeHintName('ShellExecuteW'), 2);

  // DLL Name Strings
  const dllKernel32Rva = alloc(toAsciiZ('KERNEL32.dll'), 2);
  const dllShell32Rva = alloc(toAsciiZ('SHELL32.dll'), 2);

  // Populate ILT & IAT (PE32+ uses 64-bit QWORD thunks)
  iltBuf.writeBigUInt64LE(BigInt(hnGetModRva), 0);
  iltBuf.writeBigUInt64LE(BigInt(hnExitProcRva), 8);
  iltBuf.writeBigUInt64LE(0n, 16);
  iltBuf.writeBigUInt64LE(BigInt(hnShellExecRva), 24);
  iltBuf.writeBigUInt64LE(0n, 32);
  iltBuf.copy(iatBuf);

  // Descriptor 0: KERNEL32.dll
  idtBuf.writeUInt32LE(iltRva + 0, 0); // OriginalFirstThunk
  idtBuf.writeUInt32LE(0, 4); // TimeDateStamp
  idtBuf.writeUInt32LE(0, 8); // ForwarderChain
  idtBuf.writeUInt32LE(dllKernel32Rva, 12); // Name
  idtBuf.writeUInt32LE(iatRva + 0, 16); // FirstThunk

  // Descriptor 1: SHELL32.dll
  idtBuf.writeUInt32LE(iltRva + 24, 20);
  idtBuf.writeUInt32LE(0, 24);
  idtBuf.writeUInt32LE(0, 28);
  idtBuf.writeUInt32LE(dllShell32Rva, 32);
  idtBuf.writeUInt32LE(iatRva + 24, 36);

  // UTF-16LE launcher strings
  const strOpenRva = alloc(toUtf16LeZ('open'), 2);
  const strPowershellRva = alloc(toUtf16LeZ('powershell.exe'), 2);
  const strPrefixRva = alloc(
    toUtf16LeZ(
      `-NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Normal -Command "$p='`
    ),
    2
  );
  const strSuffixRva = alloc(
    toUtf16LeZ(
      `';Add-Type -AssemblyName System.IO.Compression.FileSystem;$t=Join-Path $env:TEMP ('AuthShieldSetup_'+[guid]::NewGuid().ToString('N'));[IO.Compression.ZipFile]::ExtractToDirectory($p,$t);try{& (Join-Path $t 'AuthShield-Wizard.ps1') -SelfExe $p}finally{Remove-Item -LiteralPath $t -Recurse -Force -ErrorAction SilentlyContinue}"`
    ),
    2
  );

  return {
    buffer: Buffer.concat(parts),
    importDirRva,
    importDirSize: 60,
    iatRva,
    iatSize: 40,
    iatGetModuleFileNameW,
    iatExitProcess,
    iatShellExecuteW,
    strOpenRva,
    strPowershellRva,
    strPrefixRva,
    strSuffixRva,
  };
}

// ============================================================================
// x86-64 Windows GUI Entry Point Machine Code Assembler (.text)
// Strictly adheres to Microsoft x64 Calling Convention (ASLR / RIP-relative)
// ============================================================================
function assembleWin64SfxCode(
  textRva: number,
  rdata: RdataLayout,
  selfPathBufRva: number,
  cmdArgsBufRva: number
): Buffer {
  const bytes: number[] = [];
  const labels = new Map<string, number>();
  const fixups: Array<{ patchOffset: number; targetLabel: string }> = [];

  const emit = (...vals: number[]) => {
    for (const v of vals) bytes.push(v & 0xff);
  };
  const emitU32 = (v: number) => {
    emit(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
  };
  const emitRipDisp = (targetRva: number) => {
    const nextRip = textRva + bytes.length + 4;
    const rel = (targetRva - nextRip) | 0;
    emitU32(rel >>> 0);
  };
  const markLabel = (name: string) => {
    labels.set(name, bytes.length);
  };
  const emitBranch32 = (opcodes: number[], targetLabel: string) => {
    emit(...opcodes);
    fixups.push({ patchOffset: bytes.length, targetLabel });
    emitU32(0);
  };

  // Entry point: Windows loader sets RSP % 16 == 8.
  // sub rsp, 0x48 -> 72 bytes (32B shadow + 16B stack args + 24B align) => RSP % 16 == 0!
  emit(0x48, 0x83, 0xec, 0x48);

  // 1. GetModuleFileNameW(NULL, selfPathBuf, 1020)
  emit(0x31, 0xc9); // xor ecx, ecx
  emit(0x48, 0x8d, 0x15);
  emitRipDisp(selfPathBufRva); // lea rdx, [rip + selfPathBuf]
  emit(0x41, 0xb8);
  emitU32(1020); // mov r8d, 1020
  emit(0xff, 0x15);
  emitRipDisp(rdata.iatGetModuleFileNameW); // call [rip + GetModuleFileNameW]
  emit(0x85, 0xc0); // test eax, eax
  emitBranch32([0x0f, 0x84], 'fail_exit'); // jz fail_exit

  // 2. Build cmdArgsBuf using volatile registers r10 (src) and r11 (dst)
  emit(0x4c, 0x8d, 0x1d);
  emitRipDisp(cmdArgsBufRva); // lea r11, [rip + cmdArgsBuf]

  // 2a. Copy strPrefix (excluding NUL)
  emit(0x4c, 0x8d, 0x15);
  emitRipDisp(rdata.strPrefixRva); // lea r10, [rip + strPrefix]
  markLabel('copy_prefix');
  emit(0x66, 0x41, 0x8b, 0x02); // mov ax, word ptr [r10]
  emit(0x66, 0x85, 0xc0); // test ax, ax
  emitBranch32([0x0f, 0x84], 'done_prefix'); // jz done_prefix
  emit(0x66, 0x41, 0x89, 0x03); // mov word ptr [r11], ax
  emit(0x49, 0x83, 0xc2, 0x02); // add r10, 2
  emit(0x49, 0x83, 0xc3, 0x02); // add r11, 2
  emitBranch32([0xe9], 'copy_prefix'); // jmp copy_prefix
  markLabel('done_prefix');

  // 2b. Copy selfPathBuf (escaping single quote 0x0027 -> '')
  emit(0x4c, 0x8d, 0x15);
  emitRipDisp(selfPathBufRva); // lea r10, [rip + selfPathBuf]
  markLabel('copy_path');
  emit(0x66, 0x41, 0x8b, 0x02); // mov ax, word ptr [r10]
  emit(0x66, 0x85, 0xc0); // test ax, ax
  emitBranch32([0x0f, 0x84], 'done_path'); // jz done_path
  emit(0x66, 0x41, 0x89, 0x03); // mov word ptr [r11], ax
  emit(0x49, 0x83, 0xc3, 0x02); // add r11, 2
  emit(0x66, 0x3d, 0x27, 0x00); // cmp ax, 0x0027
  emitBranch32([0x0f, 0x85], 'next_path_char'); // jne next_path_char
  emit(0x66, 0x41, 0x89, 0x03); // mov word ptr [r11], ax (doubled quote)
  emit(0x49, 0x83, 0xc3, 0x02); // add r11, 2
  markLabel('next_path_char');
  emit(0x49, 0x83, 0xc2, 0x02); // add r10, 2
  emitBranch32([0xe9], 'copy_path'); // jmp copy_path
  markLabel('done_path');

  // 2c. Copy strSuffix (including NUL terminator)
  emit(0x4c, 0x8d, 0x15);
  emitRipDisp(rdata.strSuffixRva); // lea r10, [rip + strSuffix]
  markLabel('copy_suffix');
  emit(0x66, 0x41, 0x8b, 0x02); // mov ax, word ptr [r10]
  emit(0x66, 0x41, 0x89, 0x03); // mov word ptr [r11], ax
  emit(0x49, 0x83, 0xc2, 0x02); // add r10, 2
  emit(0x49, 0x83, 0xc3, 0x02); // add r11, 2
  emit(0x66, 0x85, 0xc0); // test ax, ax
  emitBranch32([0x0f, 0x85], 'copy_suffix'); // jnz copy_suffix

  // 3. ShellExecuteW(NULL, L"open", L"powershell.exe", cmdArgsBuf, NULL, SW_SHOWNORMAL=1)
  emit(0x31, 0xc9); // xor ecx, ecx (hwnd = NULL)
  emit(0x48, 0x8d, 0x15);
  emitRipDisp(rdata.strOpenRva); // lea rdx, [rip + L"open"]
  emit(0x4c, 0x8d, 0x05);
  emitRipDisp(rdata.strPowershellRva); // lea r8, [rip + L"powershell.exe"]
  emit(0x4c, 0x8d, 0x0d);
  emitRipDisp(cmdArgsBufRva); // lea r9, [rip + cmdArgsBuf]
  emit(0x48, 0xc7, 0x44, 0x24, 0x20, 0x00, 0x00, 0x00, 0x00); // mov qword ptr [rsp+0x20], 0
  emit(0xc7, 0x44, 0x24, 0x28, 0x01, 0x00, 0x00, 0x00); // mov dword ptr [rsp+0x28], 1 (SW_SHOWNORMAL)
  emit(0xff, 0x15);
  emitRipDisp(rdata.iatShellExecuteW); // call [rip + ShellExecuteW]

  // Check return value > 32
  emit(0x48, 0x83, 0xf8, 0x20); // cmp rax, 32
  emitBranch32([0x0f, 0x86], 'fail_exit'); // jbe fail_exit

  // ExitProcess(0)
  emit(0x31, 0xc9); // xor ecx, ecx
  emit(0xff, 0x15);
  emitRipDisp(rdata.iatExitProcess); // call [rip + ExitProcess]

  markLabel('fail_exit');
  emit(0xb9, 0x01, 0x00, 0x00, 0x00); // mov ecx, 1
  emit(0xff, 0x15);
  emitRipDisp(rdata.iatExitProcess); // call [rip + ExitProcess]

  const buf = Buffer.from(bytes);
  for (const fx of fixups) {
    const targetOffset = labels.get(fx.targetLabel);
    if (targetOffset === undefined) {
      throw new Error(`Missing x64 branch label: ${fx.targetLabel}`);
    }
    const rel = (targetOffset - (fx.patchOffset + 4)) | 0;
    buf.writeInt32LE(rel, fx.patchOffset);
  }
  return buf;
}

// ============================================================================
// Complete PE32+ Self-Extracting Windows GUI Setup Executable Builder
// ============================================================================
export function buildPe32PlusSfxSetupExe(
  overlayEntries: ZipEntrySpec[],
  appVersion: string
): {
  buffer: Buffer;
  validation: Pe32ValidationReport;
} {
  const SECTION_ALIGN = 0x1000;
  const FILE_ALIGN = 0x0200;
  const SIZE_OF_HEADERS = 0x0400;

  // Section RVAs
  const TEXT_RVA = 0x1000;
  const RDATA_RVA = 0x2000;
  const DATA_RVA = 0x3000;
  const DATA_VSIZE = 0x2000; // selfPathBuf (0x3000..0x37FF) + cmdArgsBuf (0x3800..0x4FFF)
  const RSRC_RVA = 0x5000;

  const rdata = buildRdataSection(RDATA_RVA);
  const textCode = assembleWin64SfxCode(TEXT_RVA, rdata, DATA_RVA, DATA_RVA + 0x0800);
  const rsrcData = buildManifestResourceSection(RSRC_RVA, appVersion);

  const textRawSize = alignUp(textCode.length, FILE_ALIGN);
  const rdataRawSize = alignUp(rdata.buffer.length, FILE_ALIGN);
  const dataRawSize = FILE_ALIGN; // 512 bytes initialized zero; loader zero-fills rest up to 0x2000
  const rsrcRawSize = alignUp(rsrcData.length, FILE_ALIGN);

  const textRawPtr = SIZE_OF_HEADERS;
  const rdataRawPtr = textRawPtr + textRawSize;
  const dataRawPtr = rdataRawPtr + rdataRawSize;
  const rsrcRawPtr = dataRawPtr + dataRawSize;
  const peStubSize = rsrcRawPtr + rsrcRawSize;

  const sizeOfImage = RSRC_RVA + alignUp(rsrcData.length, SECTION_ALIGN);

  const peHeader = Buffer.alloc(SIZE_OF_HEADERS);

  // 1. DOS Header (64 bytes) + Minimal DOS Stub (64 bytes)
  peHeader.write('MZ', 0, 'ascii');
  peHeader.writeUInt16LE(0x0090, 2); // e_cblp
  peHeader.writeUInt16LE(0x0003, 4); // e_cp
  peHeader.writeUInt16LE(0x0004, 8); // e_cparhdr
  peHeader.writeUInt16LE(0xffff, 12); // e_maxalloc
  peHeader.writeUInt16LE(0x00b8, 16); // e_sp
  peHeader.writeUInt16LE(0x0040, 24); // e_lfarlc
  const peOffset = 0x80;
  peHeader.writeUInt32LE(peOffset, 60); // e_lfanew = 0x80

  // Classic 16-bit DOS stub ("This program cannot be run in DOS mode.")
  const dosStub = Buffer.from([
    0x0e, 0x1f, 0xba, 0x0e, 0x00, 0xb4, 0x09, 0xcd, 0x21, 0xb8, 0x01, 0x4c, 0xcd, 0x21,
  ]);
  dosStub.copy(peHeader, 0x40);
  peHeader.write('This program cannot be run in DOS mode.\r\r\n$', 0x4e, 'ascii');

  // 2. PE Signature (4 bytes at 0x80)
  peHeader.write('PE\0\0', peOffset, 'ascii');

  // 3. COFF File Header (20 bytes at 0x84)
  const coffOff = peOffset + 4;
  peHeader.writeUInt16LE(0x8664, coffOff + 0); // Machine: IMAGE_FILE_MACHINE_AMD64
  peHeader.writeUInt16LE(4, coffOff + 2); // NumberOfSections: 4
  peHeader.writeUInt32LE(Math.floor(Date.now() / 1000) >>> 0, coffOff + 4); // TimeDateStamp
  peHeader.writeUInt32LE(0, coffOff + 8); // PointerToSymbolTable
  peHeader.writeUInt32LE(0, coffOff + 12); // NumberOfSymbols
  peHeader.writeUInt16LE(240, coffOff + 16); // SizeOfOptionalHeader (PE32+ standard = 240)
  // Characteristics: EXECUTABLE_IMAGE (0x0002) | LARGE_ADDRESS_AWARE (0x0020)
  peHeader.writeUInt16LE(0x0022, coffOff + 18);

  // 4. Optional Header PE32+ (240 bytes at 0x98)
  const optOff = coffOff + 20;
  peHeader.writeUInt16LE(0x020b, optOff + 0); // Magic: PE32+ (64-bit)
  peHeader.writeUInt8(14, optOff + 2); // MajorLinkerVersion
  peHeader.writeUInt8(38, optOff + 3); // MinorLinkerVersion
  peHeader.writeUInt32LE(textRawSize, optOff + 4); // SizeOfCode
  peHeader.writeUInt32LE(rdataRawSize + dataRawSize + rsrcRawSize, optOff + 8); // SizeOfInitializedData
  peHeader.writeUInt32LE(0, optOff + 12); // SizeOfUninitializedData
  peHeader.writeUInt32LE(TEXT_RVA, optOff + 16); // AddressOfEntryPoint
  peHeader.writeUInt32LE(TEXT_RVA, optOff + 20); // BaseOfCode
  peHeader.writeBigUInt64LE(0x0000000140000000n, optOff + 24); // ImageBase
  peHeader.writeUInt32LE(SECTION_ALIGN, optOff + 32); // SectionAlignment
  peHeader.writeUInt32LE(FILE_ALIGN, optOff + 36); // FileAlignment
  peHeader.writeUInt16LE(6, optOff + 40); // MajorOperatingSystemVersion (Vista/Win7/10/11)
  peHeader.writeUInt16LE(0, optOff + 42); // MinorOperatingSystemVersion
  peHeader.writeUInt16LE(3, optOff + 44); // MajorImageVersion
  peHeader.writeUInt16LE(1, optOff + 46); // MinorImageVersion
  peHeader.writeUInt16LE(6, optOff + 48); // MajorSubsystemVersion
  peHeader.writeUInt16LE(0, optOff + 50); // MinorSubsystemVersion
  peHeader.writeUInt32LE(0, optOff + 52); // Win32VersionValue
  peHeader.writeUInt32LE(sizeOfImage, optOff + 56); // SizeOfImage
  peHeader.writeUInt32LE(SIZE_OF_HEADERS, optOff + 60); // SizeOfHeaders
  const checksumFieldOffset = optOff + 64;
  peHeader.writeUInt32LE(0, checksumFieldOffset); // CheckSum (patched after overlay append)
  peHeader.writeUInt16LE(2, optOff + 68); // Subsystem: IMAGE_SUBSYSTEM_WINDOWS_GUI (2)
  // DllCharacteristics: HIGH_ENTROPY_VA(0x0020) | DYNAMIC_BASE(0x0040) | NX_COMPAT(0x0100) | TERMINAL_SERVER_AWARE(0x8000)
  peHeader.writeUInt16LE(0x8160, optOff + 70);
  peHeader.writeBigUInt64LE(0x00100000n, optOff + 72); // SizeOfStackReserve (1MB)
  peHeader.writeBigUInt64LE(0x00001000n, optOff + 80); // SizeOfStackCommit (4KB)
  peHeader.writeBigUInt64LE(0x00100000n, optOff + 88); // SizeOfHeapReserve (1MB)
  peHeader.writeBigUInt64LE(0x00001000n, optOff + 96); // SizeOfHeapCommit (4KB)
  peHeader.writeUInt32LE(0, optOff + 104); // LoaderFlags
  peHeader.writeUInt32LE(16, optOff + 108); // NumberOfRvaAndSizes

  // Data Directories (16 * 8 = 128 bytes at optOff + 112)
  const ddOff = optOff + 112;
  // [1] IMAGE_DIRECTORY_ENTRY_IMPORT
  peHeader.writeUInt32LE(rdata.importDirRva, ddOff + 1 * 8 + 0);
  peHeader.writeUInt32LE(rdata.importDirSize, ddOff + 1 * 8 + 4);
  // [2] IMAGE_DIRECTORY_ENTRY_RESOURCE
  peHeader.writeUInt32LE(RSRC_RVA, ddOff + 2 * 8 + 0);
  peHeader.writeUInt32LE(rsrcData.length, ddOff + 2 * 8 + 4);
  // [12] IMAGE_DIRECTORY_ENTRY_IAT
  peHeader.writeUInt32LE(rdata.iatRva, ddOff + 12 * 8 + 0);
  peHeader.writeUInt32LE(rdata.iatSize, ddOff + 12 * 8 + 4);

  // 5. Section Headers (4 * 40 = 160 bytes at optOff + 240)
  const secOff = optOff + 240;
  const writeSec = (
    idx: number,
    name: string,
    vSize: number,
    vAddr: number,
    rawSize: number,
    rawPtr: number,
    chars: number
  ) => {
    const o = secOff + idx * 40;
    peHeader.write(name.slice(0, 8), o, 'ascii');
    peHeader.writeUInt32LE(vSize, o + 8);
    peHeader.writeUInt32LE(vAddr, o + 12);
    peHeader.writeUInt32LE(rawSize, o + 16);
    peHeader.writeUInt32LE(rawPtr, o + 20);
    peHeader.writeUInt32LE(chars >>> 0, o + 36);
  };

  writeSec(0, '.text', textCode.length, TEXT_RVA, textRawSize, textRawPtr, 0x60000020);
  writeSec(1, '.rdata', rdata.buffer.length, RDATA_RVA, rdataRawSize, rdataRawPtr, 0x40000040);
  writeSec(2, '.data', DATA_VSIZE, DATA_RVA, dataRawSize, dataRawPtr, 0xc0000040);
  writeSec(3, '.rsrc', rsrcData.length, RSRC_RVA, rsrcRawSize, rsrcRawPtr, 0x40000040);

  // Assemble padded sections
  const textSec = Buffer.alloc(textRawSize);
  textCode.copy(textSec);
  const rdataSec = Buffer.alloc(rdataRawSize);
  rdata.buffer.copy(rdataSec);
  const dataSec = Buffer.alloc(dataRawSize);
  const rsrcSec = Buffer.alloc(rsrcRawSize);
  rsrcData.copy(rsrcSec);

  const peStub = Buffer.concat([peHeader, textSec, rdataSec, dataSec, rsrcSec]);
  if (peStub.length !== peStubSize) {
    throw new Error(`PE32+ stub layout mismatch: ${peStub.length} !== ${peStubSize}`);
  }

  // Build offset-aware self-extracting ZIP overlay starting right at peStubSize
  const overlayZip = buildOffsetAwareZip(overlayEntries, peStubSize);
  const fullExe = Buffer.concat([peStub, overlayZip]);

  // Write exact Windows PE32+ Checksum across the full executable
  const checksum = computePeChecksum(fullExe, checksumFieldOffset);
  fullExe.writeUInt32LE(checksum >>> 0, checksumFieldOffset);

  const validation = validatePe32PlusExecutable(fullExe);
  if (!validation.valid) {
    throw new Error(`PE32+ integrity validation failed: ${validation.errors.join('; ')}`);
  }

  return { buffer: fullExe, validation };
}

// ============================================================================
// Strict PE32+ Structural & Integrity Validator
// ============================================================================
export function validatePe32PlusExecutable(buf: Buffer): Pe32ValidationReport {
  const errors: string[] = [];
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

  if (buf.length < 0x400) {
    return {
      valid: false,
      architecture: 'unknown',
      subsystem: 'unknown',
      peMagic: '0x0000',
      sectionCount: 0,
      checksumStored: '0x00000000',
      checksumComputed: '0x00000000',
      checksumMatch: false,
      hasImportTable: false,
      hasUacManifest: false,
      overlayZipOffset: -1,
      overlayZipValid: false,
      totalBytes: buf.length,
      sha256,
      errors: ['File smaller than minimum PE32+ header size.'],
    };
  }

  if (buf.toString('ascii', 0, 2) !== 'MZ') errors.push('Missing DOS MZ header signature.');
  const peOffset = buf.readUInt32LE(60);
  if (peOffset + 264 > buf.length || buf.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0') {
    errors.push('Missing PE\\0\\0 signature at e_lfanew.');
  }

  const coffOff = peOffset + 4;
  const machine = buf.readUInt16LE(coffOff);
  const sectionCount = buf.readUInt16LE(coffOff + 2);
  const optSize = buf.readUInt16LE(coffOff + 16);
  const optOff = coffOff + 20;
  const magic = buf.readUInt16LE(optOff);
  const subsystemCode = buf.readUInt16LE(optOff + 68);
  const checksumFieldOffset = optOff + 64;
  const checksumStoredNum = buf.readUInt32LE(checksumFieldOffset);
  const checksumComputedNum = computePeChecksum(buf, checksumFieldOffset);
  const checksumMatch = checksumStoredNum === checksumComputedNum;

  if (machine !== 0x8664) errors.push(`Expected AMD64 (0x8664), got 0x${machine.toString(16)}.`);
  if (magic !== 0x020b) errors.push(`Expected PE32+ magic (0x020b), got 0x${magic.toString(16)}.`);
  if (optSize !== 240) errors.push(`Unexpected PE32+ OptionalHeader size: ${optSize}.`);
  if (!checksumMatch) errors.push('PE32+ header checksum mismatch.');

  const ddOff = optOff + 112;
  const importRva = buf.readUInt32LE(ddOff + 8);
  const importSize = buf.readUInt32LE(ddOff + 12);
  const rsrcRva = buf.readUInt32LE(ddOff + 16);
  const rsrcSize = buf.readUInt32LE(ddOff + 20);
  const hasImportTable = importRva > 0 && importSize >= 40;
  const hasUacManifest =
    rsrcRva > 0 && rsrcSize > 0 && buf.includes(Buffer.from('requireAdministrator', 'utf8'));

  if (!hasImportTable) errors.push('Missing Windows PE Import Directory Table.');
  if (!hasUacManifest) errors.push('Missing embedded Windows UAC requireAdministrator manifest.');

  // Determine end of last PE section -> overlay ZIP offset
  const secOff = optOff + optSize;
  let lastRawEnd = 0;
  for (let i = 0; i < sectionCount; i++) {
    const o = secOff + i * 40;
    const rawSize = buf.readUInt32LE(o + 16);
    const rawPtr = buf.readUInt32LE(o + 20);
    if (rawPtr + rawSize > buf.length) {
      errors.push(`Section ${i} extends beyond EOF.`);
    }
    if (rawPtr + rawSize > lastRawEnd) lastRawEnd = rawPtr + rawSize;
  }

  let overlayZipValid = false;
  if (lastRawEnd > 0 && lastRawEnd + 22 <= buf.length) {
    const hasLocalZipSig = buf.readUInt32LE(lastRawEnd) === 0x04034b50;
    const hasEocdSig = buf.readUInt32LE(buf.length - 22) === 0x06054b50;
    const cdOffset = buf.readUInt32LE(buf.length - 6);
    const hasCdSig = cdOffset < buf.length - 22 && buf.readUInt32LE(cdOffset) === 0x02014b50;
    overlayZipValid = hasLocalZipSig && hasEocdSig && hasCdSig;
  }
  if (!overlayZipValid) errors.push('Self-extracting ZIP overlay failed signature verification.');

  return {
    valid: errors.length === 0,
    architecture: machine === 0x8664 ? 'x86-64 (AMD64)' : `0x${machine.toString(16)}`,
    subsystem:
      subsystemCode === 2
        ? 'Windows GUI (PE32+)'
        : subsystemCode === 3
          ? 'Windows Console (PE32+)'
          : `Subsystem ${subsystemCode}`,
    peMagic: `0x${magic.toString(16).padStart(4, '0')}`,
    sectionCount,
    checksumStored: `0x${checksumStoredNum.toString(16).padStart(8, '0').toUpperCase()}`,
    checksumComputed: `0x${checksumComputedNum.toString(16).padStart(8, '0').toUpperCase()}`,
    checksumMatch,
    hasImportTable,
    hasUacManifest,
    overlayZipOffset: lastRawEnd,
    overlayZipValid,
    totalBytes: buf.length,
    sha256,
    errors,
  };
}
