import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { 
  saveChunk, 
  getChunkCount, 
  ensureChunksDir,
  markUploadComplete
} from '../../lib/storage';

// Increase the max duration for this route (for Vercel, etc.)
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    
    const chunkIndex = parseInt(formData.get('chunkIndex') as string);
    const totalChunks = parseInt(formData.get('totalChunks') as string);
    const fileName = formData.get('fileName') as string;
    const fileId = formData.get('fileId') as string || uuidv4();
    const fileSize = parseInt(formData.get('fileSize') as string) || 0;
    const chunk = formData.get('chunk') as Blob;
    
    if (!chunk || isNaN(chunkIndex) || isNaN(totalChunks) || !fileName) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    // Ensure chunks directory exists
    ensureChunksDir(fileId);
    
    // Save the chunk
    const buffer = Buffer.from(await chunk.arrayBuffer());
    saveChunk(fileId, chunkIndex, buffer);
    
    // Check if all chunks have been received
    const receivedChunks = getChunkCount(fileId);
    
    if (receivedChunks === totalChunks) {
      // Mark upload as complete but don't process yet
      markUploadComplete(fileId, fileName, totalChunks, fileSize);
      
      return NextResponse.json({
        success: true,
        complete: true,
        needsProcessing: true,
        fileId,
        fileName
      });
    }
    
    return NextResponse.json({
      success: true,
      complete: false,
      fileId,
      receivedChunks,
      totalChunks
    });
    
  } catch (error) {
    console.error('Upload error:', error);
    return NextResponse.json(
      { error: 'Failed to process upload' },
      { status: 500 }
    );
  }
}
