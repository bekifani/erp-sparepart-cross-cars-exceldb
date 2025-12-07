import fs from 'fs';
import path from 'path';
import { FileMetadata } from '../types';

const UPLOADS_DIR = path.join(process.cwd(), 'uploads');
const FILES_DIR = path.join(UPLOADS_DIR, 'files');
const METADATA_FILE = path.join(UPLOADS_DIR, 'metadata.json');
const PENDING_FILE = path.join(UPLOADS_DIR, 'pending.json');

interface PendingUpload {
  fileId: string;
  fileName: string;
  totalChunks: number;
  fileSize: number;
  createdAt: string;
}

export function ensureUploadsDir() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  if (!fs.existsSync(FILES_DIR)) {
    fs.mkdirSync(FILES_DIR, { recursive: true });
  }
}

export function getChunksDir(fileId: string) {
  return path.join(UPLOADS_DIR, 'chunks', fileId);
}

export function ensureChunksDir(fileId: string) {
  const chunksDir = getChunksDir(fileId);
  if (!fs.existsSync(chunksDir)) {
    fs.mkdirSync(chunksDir, { recursive: true });
  }
  return chunksDir;
}

export function getMetadata(): FileMetadata[] {
  ensureUploadsDir();
  if (!fs.existsSync(METADATA_FILE)) {
    return [];
  }
  try {
    const data = fs.readFileSync(METADATA_FILE, 'utf-8');
    return JSON.parse(data);
  } catch {
    return [];
  }
}

export function saveMetadata(metadata: FileMetadata[]) {
  ensureUploadsDir();
  fs.writeFileSync(METADATA_FILE, JSON.stringify(metadata, null, 2));
}

export function addFileMetadata(file: FileMetadata) {
  const metadata = getMetadata();
  const existingIndex = metadata.findIndex(f => f.id === file.id);
  if (existingIndex >= 0) {
    metadata[existingIndex] = file;
  } else {
    metadata.push(file);
  }
  saveMetadata(metadata);
}

export function getFileMetadata(fileId: string): FileMetadata | null {
  const metadata = getMetadata();
  return metadata.find(f => f.id === fileId) || null;
}

export function deleteFileMetadata(fileId: string) {
  const metadata = getMetadata();
  const filtered = metadata.filter(f => f.id !== fileId);
  saveMetadata(filtered);
  
  // Clean up chunks directory
  const chunksDir = getChunksDir(fileId);
  if (fs.existsSync(chunksDir)) {
    fs.rmSync(chunksDir, { recursive: true });
  }
  
  // Clean up saved file
  const filePath = getFilePath(fileId);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

export function saveChunk(fileId: string, chunkIndex: number, data: Buffer) {
  const chunksDir = ensureChunksDir(fileId);
  const chunkPath = path.join(chunksDir, `chunk_${chunkIndex}`);
  fs.writeFileSync(chunkPath, data);
}

export function assembleChunks(fileId: string, totalChunks: number): Buffer {
  const chunksDir = getChunksDir(fileId);
  const chunks: Buffer[] = [];
  
  for (let i = 0; i < totalChunks; i++) {
    const chunkPath = path.join(chunksDir, `chunk_${i}`);
    if (fs.existsSync(chunkPath)) {
      chunks.push(fs.readFileSync(chunkPath));
    }
  }
  
  // Clean up chunks after assembly
  if (fs.existsSync(chunksDir)) {
    fs.rmSync(chunksDir, { recursive: true });
  }
  
  return Buffer.concat(chunks);
}

export function getChunkCount(fileId: string): number {
  const chunksDir = getChunksDir(fileId);
  if (!fs.existsSync(chunksDir)) {
    return 0;
  }
  return fs.readdirSync(chunksDir).filter(f => f.startsWith('chunk_')).length;
}

// File storage
export function getFilePath(fileId: string): string {
  ensureUploadsDir();
  return path.join(FILES_DIR, `${fileId}.xlsx`);
}

export function saveFile(fileId: string, buffer: Buffer): string {
  const filePath = getFilePath(fileId);
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

export function getFile(fileId: string): Buffer | null {
  const filePath = getFilePath(fileId);
  if (!fs.existsSync(filePath)) {
    return null;
  }
  return fs.readFileSync(filePath);
}

// Pending uploads management
function getPendingUploads(): PendingUpload[] {
  ensureUploadsDir();
  if (!fs.existsSync(PENDING_FILE)) {
    return [];
  }
  try {
    const data = fs.readFileSync(PENDING_FILE, 'utf-8');
    return JSON.parse(data);
  } catch {
    return [];
  }
}

function savePendingUploads(pending: PendingUpload[]) {
  ensureUploadsDir();
  fs.writeFileSync(PENDING_FILE, JSON.stringify(pending, null, 2));
}

export function markUploadComplete(fileId: string, fileName: string, totalChunks: number, fileSize: number) {
  const pending = getPendingUploads();
  const existingIndex = pending.findIndex(p => p.fileId === fileId);
  
  const newPending: PendingUpload = {
    fileId,
    fileName,
    totalChunks,
    fileSize,
    createdAt: new Date().toISOString()
  };
  
  if (existingIndex >= 0) {
    pending[existingIndex] = newPending;
  } else {
    pending.push(newPending);
  }
  
  savePendingUploads(pending);
}

export function getPendingUpload(fileId: string): PendingUpload | null {
  const pending = getPendingUploads();
  return pending.find(p => p.fileId === fileId) || null;
}

export function removePendingUpload(fileId: string) {
  const pending = getPendingUploads();
  const filtered = pending.filter(p => p.fileId !== fileId);
  savePendingUploads(filtered);
}
