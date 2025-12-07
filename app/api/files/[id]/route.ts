import { NextRequest, NextResponse } from 'next/server';
import { 
  getFileFromDatabase, 
  deleteFileFromDatabase,
  getSheetData,
  getSheetHeaders,
  searchInFile,
  initDatabase
} from '../../../lib/database';
import { deleteFileMetadata } from '../../../lib/storage';

// Initialize database on first request
let dbInitialized = false;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // Initialize database if needed
    if (!dbInitialized) {
      await initDatabase();
      dbInitialized = true;
    }

    const { id } = await params;
    const file = await getFileFromDatabase(id);
    
    if (!file) {
      return NextResponse.json(
        { error: 'File not found' },
        { status: 404 }
      );
    }
    
    // Check for search query
    const searchParams = request.nextUrl.searchParams;
    const searchTerm = searchParams.get('search');
    const sheetName = searchParams.get('sheet');
    const limitParam = searchParams.get('limit');
    const offsetParam = searchParams.get('offset');
    
    // Search mode
    if (searchTerm) {
      console.log(`Searching for "${searchTerm}" in file ${id}`);
      const startTime = Date.now();
      
      const results = await searchInFile(id, searchTerm, sheetName || undefined, 1000);
      
      console.log(`Search completed in ${Date.now() - startTime}ms, found ${results.length} results`);
      
      return NextResponse.json({
        file: {
          id: file.id,
          name: file.name,
          sheets: file.sheets.map((s: { name: string }) => s.name)
        },
        searchTerm,
        results,
        totalResults: results.length,
        truncated: results.length >= 1000
      });
    }
    
    // Load specific sheet data (paginated)
    if (sheetName) {
      const limit = limitParam ? parseInt(limitParam) : 100;
      const offset = offsetParam ? parseInt(offsetParam) : 0;
      
      const sheetInfo = file.sheets.find((s: { name: string }) => s.name === sheetName);
      if (!sheetInfo) {
        return NextResponse.json(
          { error: 'Sheet not found' },
          { status: 404 }
        );
      }
      
      const headers = await getSheetHeaders(sheetInfo.tableName);
      const data = await getSheetData(sheetInfo.tableName, limit, offset);
      
      // Remove row_index from the returned data
      const cleanData = data.map(row => {
        const { row_index, ...rest } = row;
        return rest;
      });
      
      return NextResponse.json({
        id: file.id,
        name: file.name,
        sheet: {
          name: sheetName,
          headers,
          data: cleanData,
          rowCount: sheetInfo.rowCount,
          offset,
          limit,
          hasMore: offset + limit < sheetInfo.rowCount
        }
      });
    }
    
    // Return file metadata with first sheet's data preview
    const firstSheet = file.sheets[0];
    let previewData: Record<string, unknown>[] = [];
    let firstSheetHeaders: string[] = [];
    
    if (firstSheet) {
      firstSheetHeaders = await getSheetHeaders(firstSheet.tableName);
      const rawData = await getSheetData(firstSheet.tableName, 100, 0);
      previewData = rawData.map(row => {
        const { row_index, ...rest } = row;
        return rest;
      });
    }
    
    return NextResponse.json({
      id: file.id,
      name: file.name,
      size: file.size,
      uploadedAt: file.uploadedAt,
      sheets: file.sheets.map((sheet: { name: string; tableName: string; rowCount: number }, index: number) => ({
        name: sheet.name,
        headers: index === 0 ? firstSheetHeaders : [],
        rowCount: sheet.rowCount,
        data: index === 0 ? previewData : undefined
      }))
    });
    
  } catch (error) {
    console.error('Error fetching file:', error);
    return NextResponse.json(
      { error: 'Failed to fetch file' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // Initialize database if needed
    if (!dbInitialized) {
      await initDatabase();
      dbInitialized = true;
    }

    const { id } = await params;
    const file = await getFileFromDatabase(id);
    
    if (!file) {
      return NextResponse.json(
        { error: 'File not found' },
        { status: 404 }
      );
    }
    
    // Delete from database
    await deleteFileFromDatabase(id);
    
    // Also clean up file storage
    try {
      deleteFileMetadata(id);
    } catch (e) {
      // Ignore storage cleanup errors
    }
    
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting file:', error);
    return NextResponse.json(
      { error: 'Failed to delete file' },
      { status: 500 }
    );
  }
}
