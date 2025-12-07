export interface ExcelSheet {
  name: string;
  data: Record<string, unknown>[];
  headers: string[];
}

// Lightweight sheet info (no data, just metadata)
export interface SheetInfo {
  name: string;
  headers: string[];
  rowCount: number;
}

export interface UploadedFile {
  id: string;
  name: string;
  size: number;
  uploadedAt: string;
  sheets: string[];
}

// Metadata stored on disk (lightweight, no actual data)
export interface FileMetadata {
  id: string;
  name: string;
  originalName: string;
  size: number;
  uploadedAt: string;
  sheets: SheetInfo[];
}

export interface ChunkUploadRequest {
  chunkIndex: number;
  totalChunks: number;
  fileName: string;
  fileId: string;
  chunk: string; // base64 encoded chunk
}

export interface SearchResult {
  sheetName: string;
  rowIndex: number;
  row: Record<string, unknown>;
  matchedColumns: string[];
}
