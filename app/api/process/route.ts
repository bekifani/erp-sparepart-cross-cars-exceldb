import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { 
  assembleChunks, 
  getPendingUpload,
  removePendingUpload,
  saveFile
} from '../../lib/storage';
import {
  initDatabase,
  createSheetTable,
  insertSheetDataBatch,
  saveFileToDatabase
} from '../../lib/database';

// Allow longer processing time for large files
export const maxDuration = 300; // 5 minutes

// Initialize database on first request
let dbInitialized = false;

// Process data in chunks to avoid memory issues
const CHUNK_SIZE = 5000;

// Detect column pairs structure (e.g., GroupId, PartNumber, GroupId, PartNumber...)
// Returns groups of column indices that form pairs
function detectColumnPairs(
  worksheet: XLSX.WorkSheet,
  range: XLSX.Range
): { uniqueHeaders: string[]; columnGroups: number[][] } {
  const headerRow = 0;
  const headers: { col: number; name: string }[] = [];
  
  // Get all headers
  for (let col = range.s.c; col <= range.e.c; col++) {
    const cellAddress = XLSX.utils.encode_cell({ r: headerRow, c: col });
    const cell = worksheet[cellAddress];
    const headerName = cell ? String(cell.v || '').trim().toLowerCase() : '';
    
    if (headerName) {
      headers.push({ col, name: headerName });
    }
  }
  
  // Find unique header pattern (first occurrence of each unique header in order)
  const uniqueHeaders: string[] = [];
  const seenInPattern = new Set<string>();
  
  for (const h of headers) {
    if (!seenInPattern.has(h.name)) {
      seenInPattern.add(h.name);
      uniqueHeaders.push(h.name);
    } else {
      // We hit a repeat, pattern established
      break;
    }
  }
  
  // Group columns by their position in the pattern
  const columnGroups: number[][] = uniqueHeaders.map(() => []);
  
  for (const h of headers) {
    const patternIndex = uniqueHeaders.indexOf(h.name);
    if (patternIndex !== -1) {
      columnGroups[patternIndex].push(h.col);
    }
  }
  
  console.log(`  Detected pattern: [${uniqueHeaders.join(', ')}]`);
  console.log(`  Column groups: ${columnGroups.map((g, i) => `${uniqueHeaders[i]}:[${g.join(',')}]`).join(', ')}`);
  
  return { uniqueHeaders, columnGroups };
}

// Extract data with column pair stacking
function* extractStackedData(
  worksheet: XLSX.WorkSheet,
  range: XLSX.Range,
  uniqueHeaders: string[],
  columnGroups: number[][]
): Generator<Record<string, string>> {
  const totalRows = range.e.r;
  const numPairSets = columnGroups[0]?.length || 0;
  
  // Process each set of column pairs
  for (let pairIndex = 0; pairIndex < numPairSets; pairIndex++) {
    // Get column indices for this pair set
    const colIndices = columnGroups.map(group => group[pairIndex]);
    
    // Process rows for this pair set
    for (let row = 1; row <= totalRows; row++) {
      const rowData: Record<string, string> = {};
      let hasData = false;
      
      for (let i = 0; i < uniqueHeaders.length; i++) {
        const col = colIndices[i];
        if (col === undefined) continue;
        
        const cellAddress = XLSX.utils.encode_cell({ r: row, c: col });
        const cell = worksheet[cellAddress];
        const value = cell ? (cell.v !== undefined ? String(cell.v).trim() : '') : '';
        
        rowData[uniqueHeaders[i]] = value;
        if (value) hasData = true;
      }
      
      if (hasData) {
        yield rowData;
      }
    }
  }
}

export async function POST(request: NextRequest) {
  try {
    // Initialize database if needed
    if (!dbInitialized) {
      await initDatabase();
      dbInitialized = true;
    }

    const { fileId } = await request.json();
    
    if (!fileId) {
      return NextResponse.json(
        { error: 'Missing fileId' },
        { status: 400 }
      );
    }

    // Get pending upload info
    const pendingUpload = getPendingUpload(fileId);
    if (!pendingUpload) {
      return NextResponse.json(
        { error: 'No pending upload found for this fileId' },
        { status: 404 }
      );
    }

    const { fileName, totalChunks, fileSize } = pendingUpload;

    // Assemble the file from chunks
    console.log(`Assembling ${totalChunks} chunks for file: ${fileName}`);
    const fileBuffer = assembleChunks(fileId, totalChunks);
    console.log(`File assembled, size: ${fileBuffer.length} bytes`);
    
    // Save the raw file to disk as backup
    console.log('Saving file to disk...');
    saveFile(fileId, fileBuffer);
    
    // Parse Excel file
    console.log('Reading Excel structure...');
    const workbook = XLSX.read(fileBuffer, { 
      type: 'buffer',
      sheetStubs: true,
      dense: false
    });
    
    const sheetsInfo: { name: string; tableName: string; rowCount: number }[] = [];
    
    // Process each sheet
    for (const sheetName of workbook.SheetNames) {
      console.log(`\nProcessing sheet: ${sheetName}`);
      const worksheet = workbook.Sheets[sheetName];
      
      if (!worksheet || !worksheet['!ref']) {
        console.log(`Sheet ${sheetName} is empty, skipping...`);
        continue;
      }
      
      // Get range info
      const range = XLSX.utils.decode_range(worksheet['!ref']);
      const totalRows = range.e.r;
      
      console.log(`Sheet has ${totalRows} rows, ${range.e.c + 1} columns`);
      
      // Detect column pair structure
      const { uniqueHeaders, columnGroups } = detectColumnPairs(worksheet, range);
      
      if (uniqueHeaders.length === 0) {
        console.log(`Sheet ${sheetName}: no valid columns, skipping...`);
        continue;
      }
      
      // Create table with unique headers only
      console.log(`Creating MySQL table for ${sheetName} with columns: [${uniqueHeaders.join(', ')}]`);
      const tableName = await createSheetTable(fileId, sheetName, uniqueHeaders);
      
      // Process and insert data in chunks using stacked extraction
      let insertedCount = 0;
      let chunkData: Record<string, string>[] = [];
      
      for (const rowData of extractStackedData(worksheet, range, uniqueHeaders, columnGroups)) {
        chunkData.push(rowData);
        
        // Insert when chunk is full
        if (chunkData.length >= CHUNK_SIZE) {
          await insertSheetDataBatch(tableName, uniqueHeaders, chunkData);
          insertedCount += chunkData.length;
          console.log(`  ${sheetName}: ${insertedCount} rows inserted...`);
          chunkData = [];
        }
      }
      
      // Insert remaining data
      if (chunkData.length > 0) {
        await insertSheetDataBatch(tableName, uniqueHeaders, chunkData);
        insertedCount += chunkData.length;
      }
      
      console.log(`Sheet ${sheetName}: Total ${insertedCount} rows inserted`);
      
      sheetsInfo.push({
        name: sheetName,
        tableName,
        rowCount: insertedCount
      });
    }
    
    // Save file metadata to database
    console.log('\nSaving file metadata to database...');
    await saveFileToDatabase(fileId, fileName, fileSize || fileBuffer.length, sheetsInfo);
    
    // Remove pending upload record
    removePendingUpload(fileId);
    
    console.log(`\nFile ${fileName} processed successfully with ${sheetsInfo.length} sheets`);
    
    return NextResponse.json({
      success: true,
      fileId,
      fileName,
      sheets: sheetsInfo.map(s => ({ name: s.name, rowCount: s.rowCount }))
    });
    
  } catch (error) {
    console.error('Processing error:', error);
    return NextResponse.json(
      { error: `Failed to process file: ${error instanceof Error ? error.message : 'Unknown error'}` },
      { status: 500 }
    );
  }
}

// GET endpoint to check processing status
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const fileId = searchParams.get('fileId');
  
  if (!fileId) {
    return NextResponse.json(
      { error: 'Missing fileId' },
      { status: 400 }
    );
  }
  
  const pendingUpload = getPendingUpload(fileId);
  
  return NextResponse.json({
    pending: !!pendingUpload,
    info: pendingUpload
  });
}
