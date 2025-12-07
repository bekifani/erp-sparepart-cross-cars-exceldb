'use client';

import { useState, useCallback, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';

interface FileUploaderProps {
  onUploadComplete: () => void;
}

const CHUNK_SIZE = 2 * 1024 * 1024; // 2MB chunks for better performance

type UploadState = 'idle' | 'uploading' | 'processing' | 'error';

export default function FileUploader({ onUploadComplete }: FileUploaderProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [uploadState, setUploadState] = useState<UploadState>('idle');
  const [progress, setProgress] = useState(0);
  const [currentFile, setCurrentFile] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processFile = async (fileId: string): Promise<boolean> => {
    try {
      const response = await fetch('/api/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fileId }),
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Processing failed');
      }
      
      return true;
    } catch (error) {
      console.error('Processing error:', error);
      throw error;
    }
  };

  const uploadFile = async (file: File) => {
    const fileId = uuidv4();
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
    
    setUploadState('uploading');
    setCurrentFile(file.name);
    setProgress(0);
    setErrorMessage(null);
    
    try {
      // Phase 1: Upload all chunks
      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
        const start = chunkIndex * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, file.size);
        const chunk = file.slice(start, end);
        
        const formData = new FormData();
        formData.append('chunk', chunk);
        formData.append('chunkIndex', chunkIndex.toString());
        formData.append('totalChunks', totalChunks.toString());
        formData.append('fileName', file.name);
        formData.append('fileId', fileId);
        formData.append('fileSize', file.size.toString());
        
        const response = await fetch('/api/upload', {
          method: 'POST',
          body: formData,
        });
        
        if (!response.ok) {
          throw new Error('Chunk upload failed');
        }
        
        // Progress for upload phase (0-90%)
        const progressPercent = Math.round(((chunkIndex + 1) / totalChunks) * 90);
        setProgress(progressPercent);
      }
      
      // Phase 2: Process the file
      setUploadState('processing');
      setProgress(95);
      
      await processFile(fileId);
      
      setProgress(100);
      
      // Small delay to show 100% before resetting
      await new Promise(resolve => setTimeout(resolve, 500));
      
      onUploadComplete();
      
    } catch (error) {
      console.error('Upload error:', error);
      setUploadState('error');
      setErrorMessage(error instanceof Error ? error.message : 'Failed to upload file');
    } finally {
      // Reset after a delay if successful
      if (uploadState !== 'error') {
        setTimeout(() => {
          setUploadState('idle');
          setCurrentFile(null);
          setProgress(0);
        }, 1000);
      }
    }
  };

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    
    if (uploadState !== 'idle') return;
    
    const files = Array.from(e.dataTransfer.files);
    const excelFile = files.find(f => 
      f.name.endsWith('.xlsx') || f.name.endsWith('.xls')
    );
    
    if (excelFile) {
      uploadFile(excelFile);
    } else {
      setErrorMessage('Please upload an Excel file (.xlsx or .xls)');
      setUploadState('error');
      setTimeout(() => {
        setUploadState('idle');
        setErrorMessage(null);
      }, 3000);
    }
  }, [uploadState]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.name.endsWith('.xlsx') || file.name.endsWith('.xls')) {
        uploadFile(file);
      } else {
        setErrorMessage('Please upload an Excel file (.xlsx or .xls)');
        setUploadState('error');
        setTimeout(() => {
          setUploadState('idle');
          setErrorMessage(null);
        }, 3000);
      }
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const resetUpload = () => {
    setUploadState('idle');
    setCurrentFile(null);
    setProgress(0);
    setErrorMessage(null);
  };

  const isUploading = uploadState === 'uploading' || uploadState === 'processing';

  return (
    <div className="upload-section">
      <div
        className={`drop-zone ${isDragging ? 'dragging' : ''} ${isUploading ? 'uploading' : ''} ${uploadState === 'error' ? 'error' : ''}`}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onClick={() => uploadState === 'idle' && fileInputRef.current?.click()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls"
          onChange={handleFileSelect}
          className="hidden-input"
          disabled={isUploading}
        />
        
        {uploadState === 'error' ? (
          <div className="upload-error">
            <div className="error-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <line x1="15" y1="9" x2="9" y2="15" />
                <line x1="9" y1="9" x2="15" y2="15" />
              </svg>
            </div>
            <p className="error-text">{errorMessage}</p>
            <button className="retry-button" onClick={(e) => { e.stopPropagation(); resetUpload(); }}>
              Try Again
            </button>
          </div>
        ) : isUploading ? (
          <div className="upload-progress">
            <div className="progress-icon">
              {uploadState === 'processing' ? (
                <svg className="processing-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                </svg>
              ) : (
                <svg className="spinner" viewBox="0 0 50 50">
                  <circle cx="25" cy="25" r="20" fill="none" strokeWidth="4" />
                </svg>
              )}
            </div>
            <p className="progress-text">
              {uploadState === 'processing' ? 'Processing Excel file...' : `Uploading ${currentFile}`}
            </p>
            <p className="progress-subtext">
              {uploadState === 'processing' 
                ? 'Parsing sheets and extracting data' 
                : 'Sending file in chunks'}
            </p>
            <div className="progress-bar-container">
              <div 
                className={`progress-bar ${uploadState === 'processing' ? 'processing' : ''}`}
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="progress-percent">
              {uploadState === 'processing' ? 'Processing...' : `${progress}%`}
            </p>
          </div>
        ) : (
          <>
            <div className="upload-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M9 8.25H7.5a2.25 2.25 0 00-2.25 2.25v9a2.25 2.25 0 002.25 2.25h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25H15M9 12l3-3m0 0l3 3m-3-3v12" />
              </svg>
            </div>
            <p className="upload-text">
              <span className="upload-highlight">Click to upload</span> or drag and drop
            </p>
            <p className="upload-hint">Excel files (.xlsx, .xls) • Supports large files up to 100MB+</p>
          </>
        )}
      </div>
    </div>
  );
}
