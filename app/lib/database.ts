import mysql from 'mysql2/promise';

// Database configuration
const dbConfig = {
  host: 'localhost',
  port: 3306,
  user: 'root',
  password: '',
  database: 'erp-sparepart-excel-sheet',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0
};

// Create connection pool
let pool: mysql.Pool | null = null;

export function getPool(): mysql.Pool {
  if (!pool) {
    pool = mysql.createPool(dbConfig);
  }
  return pool;
}

export async function query<T>(sql: string, params?: unknown[]): Promise<T> {
  const pool = getPool();
  const [results] = await pool.execute(sql, params);
  return results as T;
}

// Initialize database tables
export async function initDatabase() {
  const pool = getPool();
  
  // Create files metadata table
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS files (
      id VARCHAR(36) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      original_name VARCHAR(255) NOT NULL,
      size BIGINT NOT NULL,
      uploaded_at DATETIME NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_uploaded_at (uploaded_at)
    )
  `);
  
  // Create sheets metadata table
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS sheets (
      id INT AUTO_INCREMENT PRIMARY KEY,
      file_id VARCHAR(36) NOT NULL,
      name VARCHAR(255) NOT NULL,
      table_name VARCHAR(255) NOT NULL,
      row_count INT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE,
      INDEX idx_file_id (file_id),
      UNIQUE KEY unique_file_sheet (file_id, name)
    )
  `);
  
  console.log('Database initialized successfully');
}

// Sanitize table name to be SQL safe (MySQL limit is 64 chars)
export function sanitizeTableName(fileId: string, sheetName: string): string {
  // Use first 8 chars of fileId and truncated sheet name
  const shortFileId = fileId.replace(/-/g, '').substring(0, 8);
  const safeName = sheetName
    .replace(/[^a-zA-Z0-9]/g, '_')
    .replace(/_+/g, '_')  // Replace multiple underscores with single
    .replace(/^_|_$/g, '') // Remove leading/trailing underscores
    .substring(0, 40);
  return `s_${shortFileId}_${safeName}`.substring(0, 64);
}

// Sanitize column name to be SQL safe
export function sanitizeColumnName(name: string): string {
  if (!name || name.trim() === '') {
    return 'col_empty';
  }
  // Replace special characters and spaces
  let safeName = name
    .replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, '_')
    .replace(/^[0-9]/, 'col_$&')
    .substring(0, 60);
  
  // Ensure it's not empty
  if (!safeName || safeName === '_') {
    safeName = 'col_unnamed';
  }
  
  return safeName;
}

// Create a table for a sheet
export async function createSheetTable(
  fileId: string, 
  sheetName: string, 
  headers: string[]
): Promise<string> {
  const pool = getPool();
  const tableName = sanitizeTableName(fileId, sheetName);
  
  // Drop table if exists (for re-uploads)
  await pool.execute(`DROP TABLE IF EXISTS \`${tableName}\``);
  
  // Build column definitions
  const columnDefs = headers.map((header, index) => {
    const colName = sanitizeColumnName(header) || `col_${index}`;
    return `\`${colName}\` TEXT`;
  });
  
  // Add row_index column for ordering
  const createSQL = `
    CREATE TABLE \`${tableName}\` (
      row_index INT AUTO_INCREMENT PRIMARY KEY,
      ${columnDefs.join(',\n      ')},
      FULLTEXT INDEX ft_search (${headers.map((h, i) => `\`${sanitizeColumnName(h) || `col_${i}`}\``).join(', ')})
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `;
  
  await pool.execute(createSQL);
  
  return tableName;
}

// Batch insert data into sheet table (for chunked processing)
export async function insertSheetDataBatch(
  tableName: string,
  headers: string[],
  data: Record<string, unknown>[],
  batchSize: number = 500
): Promise<number> {
  const pool = getPool();
  const connection = await pool.getConnection();
  
  try {
    const columns = headers.map((h, i) => sanitizeColumnName(h) || `col_${i}`);
    const columnList = columns.map(c => `\`${c}\``).join(', ');
    const placeholders = columns.map(() => '?').join(', ');
    
    let insertedCount = 0;
    
    // Process in smaller batches for memory efficiency
    for (let i = 0; i < data.length; i += batchSize) {
      const batch = data.slice(i, i + batchSize);
      const values: unknown[][] = [];
      
      for (const row of batch) {
        const rowValues = headers.map(header => {
          const value = row[header];
          if (value === null || value === undefined) return '';
          return String(value).substring(0, 65535); // TEXT max length
        });
        values.push(rowValues);
      }
      
      if (values.length > 0) {
        const insertSQL = `INSERT INTO \`${tableName}\` (${columnList}) VALUES ${values.map(() => `(${placeholders})`).join(', ')}`;
        const flatValues = values.flat();
        await connection.execute(insertSQL, flatValues);
        insertedCount += values.length;
      }
    }
    
    return insertedCount;
  } finally {
    connection.release();
  }
}

// Legacy function for backwards compatibility
export async function insertSheetData(
  tableName: string,
  headers: string[],
  data: Record<string, unknown>[],
  batchSize: number = 500
): Promise<number> {
  return insertSheetDataBatch(tableName, headers, data, batchSize);
}

// Save file metadata to database
export async function saveFileToDatabase(
  fileId: string,
  name: string,
  size: number,
  sheets: { name: string; tableName: string; rowCount: number }[]
) {
  const pool = getPool();
  
  // Insert or update file record
  await pool.execute(`
    INSERT INTO files (id, name, original_name, size, uploaded_at)
    VALUES (?, ?, ?, ?, NOW())
    ON DUPLICATE KEY UPDATE
      name = VALUES(name),
      size = VALUES(size),
      uploaded_at = NOW()
  `, [fileId, name, name, size]);
  
  // Delete old sheet records for this file
  await pool.execute('DELETE FROM sheets WHERE file_id = ?', [fileId]);
  
  // Insert sheet records
  for (const sheet of sheets) {
    await pool.execute(`
      INSERT INTO sheets (file_id, name, table_name, row_count)
      VALUES (?, ?, ?, ?)
    `, [fileId, sheet.name, sheet.tableName, sheet.rowCount]);
  }
}

// Get all files from database
export async function getFilesFromDatabase() {
  const pool = getPool();
  
  const [files] = await pool.execute(`
    SELECT f.id, f.name, f.size, f.uploaded_at,
           GROUP_CONCAT(s.name ORDER BY s.id) as sheet_names
    FROM files f
    LEFT JOIN sheets s ON f.id = s.file_id
    GROUP BY f.id
    ORDER BY f.uploaded_at DESC
  `);
  
  return (files as Record<string, unknown>[]).map(file => ({
    id: file.id,
    name: file.name,
    size: file.size,
    uploadedAt: file.uploaded_at,
    sheets: file.sheet_names ? String(file.sheet_names).split(',') : []
  }));
}

// Get file metadata from database
export async function getFileFromDatabase(fileId: string) {
  const pool = getPool();
  
  const [files] = await pool.execute(`
    SELECT id, name, original_name, size, uploaded_at
    FROM files WHERE id = ?
  `, [fileId]);
  
  const fileArr = files as Record<string, unknown>[];
  if (fileArr.length === 0) return null;
  
  const file = fileArr[0];
  
  // Get sheets for this file
  const [sheets] = await pool.execute(`
    SELECT name, table_name, row_count
    FROM sheets WHERE file_id = ?
    ORDER BY id
  `, [fileId]);
  
  return {
    id: file.id,
    name: file.name,
    size: file.size,
    uploadedAt: file.uploaded_at,
    sheets: (sheets as Record<string, unknown>[]).map(s => ({
      name: s.name,
      tableName: s.table_name,
      rowCount: s.row_count
    }))
  };
}

// Get sheet data with pagination
export async function getSheetData(
  tableName: string,
  limit: number = 100,
  offset: number = 0
) {
  const pool = getPool();
  
  const [rows] = await pool.execute(
    `SELECT * FROM \`${tableName}\` ORDER BY row_index LIMIT ? OFFSET ?`,
    [limit, offset]
  );
  
  return rows as Record<string, unknown>[];
}

// Get sheet headers (column names)
export async function getSheetHeaders(tableName: string): Promise<string[]> {
  const pool = getPool();
  
  const [columns] = await pool.execute(`
    SELECT COLUMN_NAME 
    FROM INFORMATION_SCHEMA.COLUMNS 
    WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME != 'row_index'
    ORDER BY ORDINAL_POSITION
  `, [dbConfig.database, tableName]);
  
  return (columns as Record<string, unknown>[]).map(c => String(c.COLUMN_NAME));
}

// Search across all sheets or specific sheet
export async function searchInFile(
  fileId: string,
  searchTerm: string,
  sheetName?: string,
  limit: number = 1000
) {
  const pool = getPool();
  
  // Get sheets to search
  let sheetsQuery = 'SELECT name, table_name, row_count FROM sheets WHERE file_id = ?';
  const params: unknown[] = [fileId];
  
  if (sheetName) {
    sheetsQuery += ' AND name = ?';
    params.push(sheetName);
  }
  
  const [sheets] = await pool.execute(sheetsQuery, params);
  const sheetList = sheets as { name: string; table_name: string; row_count: number }[];
  
  const results: {
    sheetName: string;
    rowIndex: number;
    row: Record<string, unknown>;
    matchedColumns: string[];
  }[] = [];
  
  const searchPattern = `%${searchTerm}%`;
  
  for (const sheet of sheetList) {
    // Get columns for this table
    const headers = await getSheetHeaders(sheet.table_name);
    
    if (headers.length === 0) continue;
    
    // Build search query with LIKE on all columns
    const whereConditions = headers.map(h => `\`${h}\` LIKE ?`).join(' OR ');
    const searchParams = headers.map(() => searchPattern);
    
    try {
      const [rows] = await pool.execute(
        `SELECT * FROM \`${sheet.table_name}\` WHERE ${whereConditions} LIMIT ?`,
        [...searchParams, limit - results.length]
      );
      
      for (const row of rows as Record<string, unknown>[]) {
        const matchedColumns: string[] = [];
        const rowData: Record<string, unknown> = {};
        
        for (const header of headers) {
          const value = row[header];
          rowData[header] = value;
          if (value && String(value).toLowerCase().includes(searchTerm.toLowerCase())) {
            matchedColumns.push(header);
          }
        }
        
        results.push({
          sheetName: sheet.name,
          rowIndex: row.row_index as number,
          row: rowData,
          matchedColumns
        });
        
        if (results.length >= limit) break;
      }
    } catch (error) {
      console.error(`Error searching in ${sheet.table_name}:`, error);
    }
    
    if (results.length >= limit) break;
  }
  
  return results;
}

// Delete file and associated data
export async function deleteFileFromDatabase(fileId: string) {
  const pool = getPool();
  
  // Get sheet tables to drop
  const [sheets] = await pool.execute(
    'SELECT table_name FROM sheets WHERE file_id = ?',
    [fileId]
  );
  
  // Drop sheet tables
  for (const sheet of sheets as { table_name: string }[]) {
    try {
      await pool.execute(`DROP TABLE IF EXISTS \`${sheet.table_name}\``);
    } catch (error) {
      console.error(`Error dropping table ${sheet.table_name}:`, error);
    }
  }
  
  // Delete file record (cascade will delete sheets)
  await pool.execute('DELETE FROM files WHERE id = ?', [fileId]);
}

// Close the connection pool
export async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

