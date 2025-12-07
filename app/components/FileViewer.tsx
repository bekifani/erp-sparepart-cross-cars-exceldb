'use client';

import { useState, useEffect, useCallback } from 'react';

interface SheetMeta {
  name: string;
  headers?: string[];
  rowCount: number;
  data?: Record<string, unknown>[];
}

interface FileData {
  id: string;
  name: string;
  sheets: SheetMeta[];
}

interface CrossRefResult {
  partNumber: string;
  groupIds: string[];
  carIds: string[];
  cars: Record<string, unknown>[];
}

interface CrossRefSearchResponse {
  query: string;
  searchTime: number;
  totalPartNumbers: number;
  totalGroupIds: number;
  totalCarIds: number;
  results: CrossRefResult[];
}

interface FileViewerProps {
  fileId: string;
}

const PAGE_SIZE_OPTIONS = [25, 50, 100, 250, 500];

export default function FileViewer({ fileId }: FileViewerProps) {
  const [fileData, setFileData] = useState<FileData | null>(null);
  const [activeSheet, setActiveSheet] = useState<string>('');
  const [sheetData, setSheetData] = useState<Record<string, unknown>[]>([]);
  const [sheetHeaders, setSheetHeaders] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [crossRefResults, setCrossRefResults] = useState<CrossRefSearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingPage, setLoadingPage] = useState(false);
  const [expandedResult, setExpandedResult] = useState<number | null>(null);
  
  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [totalRows, setTotalRows] = useState(0);

  const totalPages = Math.ceil(totalRows / pageSize);

  // Load file metadata
  useEffect(() => {
    const fetchFileData = async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/files/${fileId}`);
        if (response.ok) {
          const data = await response.json();
          setFileData(data);
          if (data.sheets.length > 0) {
            const firstSheet = data.sheets[0];
            setActiveSheet(firstSheet.name);
            setTotalRows(firstSheet.rowCount);
            if (firstSheet.data) {
              setSheetData(firstSheet.data);
              setSheetHeaders(firstSheet.headers || Object.keys(firstSheet.data[0] || {}));
            }
          }
        }
      } catch (error) {
        console.error('Error fetching file:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchFileData();
    setSearchTerm('');
    setCrossRefResults(null);
    setSheetData([]);
    setSheetHeaders([]);
    setCurrentPage(1);
  }, [fileId]);

  // Load page data
  const loadPage = useCallback(async (sheetName: string, page: number, size: number) => {
    if (!fileData) return;
    
    setLoadingPage(true);
    const offset = (page - 1) * size;
    
    try {
      const response = await fetch(
        `/api/files/${fileId}?sheet=${encodeURIComponent(sheetName)}&limit=${size}&offset=${offset}`
      );
      if (response.ok) {
        const data = await response.json();
        setSheetData(data.sheet.data);
        setSheetHeaders(data.sheet.headers);
        setTotalRows(data.sheet.rowCount);
      }
    } catch (error) {
      console.error('Error loading page:', error);
    } finally {
      setLoadingPage(false);
    }
  }, [fileId, fileData]);

  // Handle sheet tab change
  const handleSheetChange = (sheetName: string) => {
    setActiveSheet(sheetName);
    setCrossRefResults(null);
    setCurrentPage(1);
    
    const sheetMeta = fileData?.sheets.find(s => s.name === sheetName);
    if (sheetMeta) {
      setTotalRows(sheetMeta.rowCount);
    }
    
    loadPage(sheetName, 1, pageSize);
  };

  // Handle page change
  const handlePageChange = (page: number) => {
    if (page < 1 || page > totalPages || page === currentPage) return;
    setCurrentPage(page);
    loadPage(activeSheet, page, pageSize);
  };

  // Handle page size change
  const handlePageSizeChange = (newSize: number) => {
    setPageSize(newSize);
    setCurrentPage(1);
    loadPage(activeSheet, 1, newSize);
  };

  // Cross-reference search
  const performCrossRefSearch = useCallback(async () => {
    if (!searchTerm.trim()) {
      setCrossRefResults(null);
      return;
    }

    setSearching(true);
    
    try {
      const response = await fetch(
        `/api/search?partNumber=${encodeURIComponent(searchTerm)}&fileId=${fileId}`
      );
      if (response.ok) {
        const data = await response.json();
        setCrossRefResults(data);
      }
    } catch (error) {
      console.error('Search error:', error);
    } finally {
      setSearching(false);
    }
  }, [fileId, searchTerm]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      performCrossRefSearch();
    }
  };

  const clearSearch = () => {
    setSearchTerm('');
    setCrossRefResults(null);
    setExpandedResult(null);
  };

  // Generate page numbers to display
  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    const maxVisible = 7;
    
    if (totalPages <= maxVisible) {
      for (let i = 1; i <= totalPages; i++) {
        pages.push(i);
      }
    } else {
      // Always show first page
      pages.push(1);
      
      if (currentPage > 3) {
        pages.push('...');
      }
      
      // Show pages around current page
      const start = Math.max(2, currentPage - 1);
      const end = Math.min(totalPages - 1, currentPage + 1);
      
      for (let i = start; i <= end; i++) {
        if (!pages.includes(i)) {
          pages.push(i);
        }
      }
      
      if (currentPage < totalPages - 2) {
        pages.push('...');
      }
      
      // Always show last page
      if (!pages.includes(totalPages)) {
        pages.push(totalPages);
      }
    }
    
    return pages;
  };

  if (loading) {
    return (
      <div className="file-viewer">
        <div className="viewer-loading">
          <div className="loading-spinner" />
          <p>Loading file data...</p>
        </div>
      </div>
    );
  }

  if (!fileData) {
    return (
      <div className="file-viewer">
        <div className="viewer-error">
          <p>Failed to load file data</p>
        </div>
      </div>
    );
  }

  const currentSheetMeta = fileData.sheets.find(s => s.name === activeSheet);
  const displayHeaders = sheetHeaders.length > 0 ? sheetHeaders : (currentSheetMeta?.headers || []);
  const startRow = (currentPage - 1) * pageSize + 1;
  const endRow = Math.min(currentPage * pageSize, totalRows);

  return (
    <div className="file-viewer">
      <div className="viewer-header">
        <div className="viewer-title">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
          </svg>
          <h2>{fileData.name}</h2>
        </div>
        
        <div className="search-box">
          <svg className="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="text"
            placeholder="Search part number..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          {searchTerm && (
            <button className="search-clear" onClick={clearSearch}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
          <button 
            className="search-button" 
            onClick={performCrossRefSearch}
            disabled={searching}
          >
            {searching ? 'Searching...' : 'Find Cars'}
          </button>
        </div>
      </div>

      {!crossRefResults && (
        <div className="sheet-tabs">
          {fileData.sheets.map((sheet) => (
            <button
              key={sheet.name}
              className={`sheet-tab ${activeSheet === sheet.name ? 'active' : ''}`}
              onClick={() => handleSheetChange(sheet.name)}
            >
              <span className="sheet-tab-name">{sheet.name}</span>
              <span className="sheet-tab-count">{sheet.rowCount.toLocaleString()}</span>
            </button>
          ))}
        </div>
      )}

      {crossRefResults !== null && (
        <div className="crossref-results">
          <div className="search-results-header">
            <div className="search-stats">
              <p>
                Found <strong>{crossRefResults.totalPartNumbers}</strong> part numbers →{' '}
                <strong>{crossRefResults.totalGroupIds}</strong> groups →{' '}
                <strong>{crossRefResults.totalCarIds}</strong> cars
                <span className="search-time"> in {crossRefResults.searchTime}ms</span>
              </p>
            </div>
            <button onClick={clearSearch}>Clear search</button>
          </div>
          
          {crossRefResults.results.length === 0 ? (
            <div className="no-results">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <p>No results found for &quot;{crossRefResults.query}&quot;</p>
              <span>Try a different part number</span>
            </div>
          ) : (
            <div className="crossref-list">
              {crossRefResults.results.map((result, idx) => (
                <div key={idx} className="crossref-item">
                  <div 
                    className="crossref-header"
                    onClick={() => setExpandedResult(expandedResult === idx ? null : idx)}
                  >
                    <div className="crossref-part">
                      <span className="part-label">Part #</span>
                      <span className="part-value">{result.partNumber}</span>
                    </div>
                    <div className="crossref-counts">
                      <span className="count-badge groups">{result.groupIds.length} groups</span>
                      <span className="count-badge cars">{result.carIds.length} cars</span>
                    </div>
                    <svg 
                      className={`expand-icon ${expandedResult === idx ? 'expanded' : ''}`}
                      viewBox="0 0 24 24" 
                      fill="none" 
                      stroke="currentColor" 
                      strokeWidth="2"
                    >
                      <path d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                  
                  {expandedResult === idx && (
                    <div className="crossref-details">
                      <div className="detail-section">
                        <h4>Group IDs ({result.groupIds.length})</h4>
                        <div className="tag-list">
                          {result.groupIds.slice(0, 20).map((gid, i) => (
                            <span key={i} className="tag group-tag">{gid}</span>
                          ))}
                          {result.groupIds.length > 20 && (
                            <span className="tag more-tag">+{result.groupIds.length - 20} more</span>
                          )}
                        </div>
                      </div>
                      
                      <div className="detail-section">
                        <h4>Compatible Cars ({result.carIds.length})</h4>
                        {result.cars.length > 0 ? (
                          <div className="cars-table">
                            <table>
                              <thead>
                                <tr>
                                  {Object.keys(result.cars[0]).map(key => (
                                    <th key={key}>{key}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {result.cars.map((car, i) => (
                                  <tr key={i}>
                                    {Object.values(car).map((val, j) => (
                                      <td key={j}>{String(val)}</td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <div className="tag-list">
                            {result.carIds.slice(0, 20).map((cid, i) => (
                              <span key={i} className="tag car-tag">{cid}</span>
                            ))}
                            {result.carIds.length > 20 && (
                              <span className="tag more-tag">+{result.carIds.length - 20} more</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!crossRefResults && (
        <div className="data-table-container">
          {loadingPage && (
            <div className="table-loading-overlay">
              <div className="loading-spinner" />
            </div>
          )}
          
          {currentSheetMeta ? (
            <>
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="row-column">#</th>
                    {displayHeaders.map((header) => (
                      <th key={header}>{header}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sheetData.map((row, idx) => (
                    <tr key={idx}>
                      <td className="row-column">{startRow + idx}</td>
                      {displayHeaders.map((header) => (
                        <td key={header}>{String(row[header] ?? '')}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              
              {/* Pagination Controls */}
              <div className="pagination">
                <div className="pagination-info">
                  <span>
                    Showing <strong>{startRow.toLocaleString()}</strong> - <strong>{endRow.toLocaleString()}</strong> of{' '}
                    <strong>{totalRows.toLocaleString()}</strong> rows
                  </span>
                </div>
                
                <div className="pagination-controls">
                  <div className="page-size-selector">
                    <label>Rows per page:</label>
                    <select 
                      value={pageSize} 
                      onChange={(e) => handlePageSizeChange(Number(e.target.value))}
                    >
                      {PAGE_SIZE_OPTIONS.map(size => (
                        <option key={size} value={size}>{size}</option>
                      ))}
                    </select>
                  </div>
                  
                  <div className="page-navigation">
                    <button 
                      className="page-btn"
                      onClick={() => handlePageChange(1)}
                      disabled={currentPage === 1}
                      title="First page"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M11 17l-5-5 5-5M18 17l-5-5 5-5" />
                      </svg>
                    </button>
                    
                    <button 
                      className="page-btn"
                      onClick={() => handlePageChange(currentPage - 1)}
                      disabled={currentPage === 1}
                      title="Previous page"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M15 19l-7-7 7-7" />
                      </svg>
                    </button>
                    
                    <div className="page-numbers">
                      {getPageNumbers().map((page, idx) => (
                        typeof page === 'number' ? (
                          <button
                            key={idx}
                            className={`page-number ${page === currentPage ? 'active' : ''}`}
                            onClick={() => handlePageChange(page)}
                          >
                            {page}
                          </button>
                        ) : (
                          <span key={idx} className="page-ellipsis">{page}</span>
                        )
                      ))}
                    </div>
                    
                    <button 
                      className="page-btn"
                      onClick={() => handlePageChange(currentPage + 1)}
                      disabled={currentPage === totalPages}
                      title="Next page"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M9 5l7 7-7 7" />
                      </svg>
                    </button>
                    
                    <button 
                      className="page-btn"
                      onClick={() => handlePageChange(totalPages)}
                      disabled={currentPage === totalPages}
                      title="Last page"
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M13 7l5 5-5 5M6 7l5 5-5 5" />
                      </svg>
                    </button>
                  </div>
                  
                  <div className="page-jump">
                    <label>Go to:</label>
                    <input
                      type="number"
                      min={1}
                      max={totalPages}
                      value={currentPage}
                      onChange={(e) => {
                        const page = parseInt(e.target.value);
                        if (page >= 1 && page <= totalPages) {
                          handlePageChange(page);
                        }
                      }}
                    />
                    <span>of {totalPages.toLocaleString()}</span>
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
