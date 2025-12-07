'use client';

import { UploadedFile } from '../types';

interface FileListProps {
  files: UploadedFile[];
  selectedFileId: string | null;
  onFileSelect: (fileId: string) => void;
  onFileDelete: (fileId: string) => void;
  loading: boolean;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function formatDate(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export default function FileList({ 
  files, 
  selectedFileId, 
  onFileSelect, 
  onFileDelete,
  loading 
}: FileListProps) {
  if (loading) {
    return (
      <div className="file-list">
        <div className="file-list-header">
          <h3>Uploaded Files</h3>
        </div>
        <div className="file-list-loading">
          <div className="loading-pulse" />
          <div className="loading-pulse" />
          <div className="loading-pulse" />
        </div>
      </div>
    );
  }

  if (files.length === 0) {
    return (
      <div className="file-list">
        <div className="file-list-header">
          <h3>Uploaded Files</h3>
        </div>
        <div className="file-list-empty">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z" />
          </svg>
          <p>No files uploaded yet</p>
          <span>Upload an Excel file to get started</span>
        </div>
      </div>
    );
  }

  return (
    <div className="file-list">
      <div className="file-list-header">
        <h3>Uploaded Files</h3>
        <span className="file-count">{files.length}</span>
      </div>
      <div className="file-list-items">
        {files.map((file, index) => (
          <div
            key={file.id}
            className={`file-item ${selectedFileId === file.id ? 'selected' : ''}`}
            onClick={() => onFileSelect(file.id)}
            style={{ animationDelay: `${index * 50}ms` }}
          >
            <div className="file-item-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
              </svg>
            </div>
            <div className="file-item-info">
              <p className="file-item-name">{file.name}</p>
              <div className="file-item-meta">
                <span>{formatFileSize(file.size)}</span>
                <span className="meta-dot">•</span>
                <span>{file.sheets.length} sheets</span>
                <span className="meta-dot">•</span>
                <span>{formatDate(file.uploadedAt)}</span>
              </div>
            </div>
            <button
              className="file-item-delete"
              onClick={(e) => {
                e.stopPropagation();
                if (confirm('Delete this file?')) {
                  onFileDelete(file.id);
                }
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
              </svg>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

