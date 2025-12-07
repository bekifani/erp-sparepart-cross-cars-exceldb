import { NextResponse } from 'next/server';
import { getFilesFromDatabase, initDatabase } from '../../lib/database';

// Initialize database on first request
let dbInitialized = false;

export async function GET() {
  try {
    // Initialize database if needed
    if (!dbInitialized) {
      await initDatabase();
      dbInitialized = true;
    }

    const files = await getFilesFromDatabase();
    
    return NextResponse.json({ files });
  } catch (error) {
    console.error('Error fetching files:', error);
    return NextResponse.json(
      { error: 'Failed to fetch files' },
      { status: 500 }
    );
  }
}
