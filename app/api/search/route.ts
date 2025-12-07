import { NextRequest, NextResponse } from 'next/server';
import { getPool, initDatabase } from '../../lib/database';

// Smart cross-reference search for spare parts
// Flow: PartNumber → GroupId → CarId

let dbInitialized = false;

interface SearchResult {
  partNumber: string;
  groupIds: string[];
  carIds: string[];
  cars: Record<string, unknown>[];
}

export async function GET(request: NextRequest) {
  try {
    // Initialize database if needed
    if (!dbInitialized) {
      await initDatabase();
      dbInitialized = true;
    }

    const searchParams = request.nextUrl.searchParams;
    const partNumber = searchParams.get('partNumber') || searchParams.get('q');
    const fileId = searchParams.get('fileId');

    if (!partNumber) {
      return NextResponse.json(
        { error: 'Missing partNumber or q parameter' },
        { status: 400 }
      );
    }

    const pool = getPool();
    const startTime = Date.now();

    // Get sheets for this file (or all files if no fileId)
    let sheetsQuery = `
      SELECT s.file_id, s.name, s.table_name, f.name as file_name
      FROM sheets s
      JOIN files f ON s.file_id = f.id
    `;
    const sheetsParams: unknown[] = [];
    
    if (fileId) {
      sheetsQuery += ' WHERE s.file_id = ?';
      sheetsParams.push(fileId);
    }

    const [sheets] = await pool.execute(sheetsQuery, sheetsParams);
    const sheetList = sheets as { file_id: string; name: string; table_name: string; file_name: string }[];

    // Categorize sheets by type (case insensitive matching)
    const sheetsByType: {
      carId: { tableName: string; fileId: string }[];
      carIdGroupId: { tableName: string; fileId: string }[];
      groupIdPartNumber: { tableName: string; fileId: string }[];
      partNumber: { tableName: string; fileId: string }[];
    } = {
      carId: [],
      carIdGroupId: [],
      groupIdPartNumber: [],
      partNumber: []
    };

    for (const sheet of sheetList) {
      const nameLower = sheet.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      
      if (nameLower.includes('groupid') && nameLower.includes('partnumber')) {
        sheetsByType.groupIdPartNumber.push({ tableName: sheet.table_name, fileId: sheet.file_id });
      } else if (nameLower.includes('carid') && nameLower.includes('groupid')) {
        sheetsByType.carIdGroupId.push({ tableName: sheet.table_name, fileId: sheet.file_id });
      } else if (nameLower === 'carid' || nameLower.includes('carmodel')) {
        sheetsByType.carId.push({ tableName: sheet.table_name, fileId: sheet.file_id });
      } else if (nameLower === 'partnumber' || nameLower.includes('part_number')) {
        sheetsByType.partNumber.push({ tableName: sheet.table_name, fileId: sheet.file_id });
      }
    }

    console.log('Sheet categorization:', {
      carId: sheetsByType.carId.length,
      carIdGroupId: sheetsByType.carIdGroupId.length,
      groupIdPartNumber: sheetsByType.groupIdPartNumber.length,
      partNumber: sheetsByType.partNumber.length
    });

    const results: SearchResult[] = [];
    const searchPattern = `%${partNumber}%`;

    // Step 1: Search in GroupId & PartNumber sheets
    const groupIds = new Set<string>();
    const partNumberMatches: { partNumber: string; groupId: string; tableName: string }[] = [];

    for (const sheet of sheetsByType.groupIdPartNumber) {
      try {
        // Get column names
        const [columns] = await pool.execute(`
          SELECT COLUMN_NAME 
          FROM INFORMATION_SCHEMA.COLUMNS 
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME != 'row_index'
          ORDER BY ORDINAL_POSITION
        `, [sheet.tableName]);
        
        const colNames = (columns as { COLUMN_NAME: string }[]).map(c => c.COLUMN_NAME);
        
        // Find partnumber and groupid columns
        const partNumCol = colNames.find(c => c.toLowerCase().includes('part'));
        const groupIdCol = colNames.find(c => c.toLowerCase().includes('group'));
        
        if (!partNumCol || !groupIdCol) continue;

        // Search for part number
        const [rows] = await pool.execute(
          `SELECT \`${partNumCol}\` as partNumber, \`${groupIdCol}\` as groupId 
           FROM \`${sheet.tableName}\` 
           WHERE \`${partNumCol}\` LIKE ? 
           LIMIT 1000`,
          [searchPattern]
        );

        for (const row of rows as { partNumber: string; groupId: string }[]) {
          if (row.groupId) {
            groupIds.add(row.groupId);
            partNumberMatches.push({
              partNumber: row.partNumber,
              groupId: row.groupId,
              tableName: sheet.tableName
            });
          }
        }
      } catch (error) {
        console.error(`Error searching in ${sheet.tableName}:`, error);
      }
    }

    console.log(`Found ${groupIds.size} unique GroupIds from part number search`);

    // Step 2: Use GroupIds to find CarIds
    const carIds = new Set<string>();
    const groupToCarMapping: Map<string, string[]> = new Map();

    if (groupIds.size > 0 && sheetsByType.carIdGroupId.length > 0) {
      for (const sheet of sheetsByType.carIdGroupId) {
        try {
          // Get column names
          const [columns] = await pool.execute(`
            SELECT COLUMN_NAME 
            FROM INFORMATION_SCHEMA.COLUMNS 
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME != 'row_index'
            ORDER BY ORDINAL_POSITION
          `, [sheet.tableName]);
          
          const colNames = (columns as { COLUMN_NAME: string }[]).map(c => c.COLUMN_NAME);
          
          // Find carid and groupid columns
          const carIdCol = colNames.find(c => c.toLowerCase().includes('car'));
          const groupIdCol = colNames.find(c => c.toLowerCase().includes('group'));
          
          if (!carIdCol || !groupIdCol) continue;

          // Search for each groupId
          const groupIdList = Array.from(groupIds);
          const placeholders = groupIdList.map(() => '?').join(',');
          
          const [rows] = await pool.execute(
            `SELECT \`${carIdCol}\` as carId, \`${groupIdCol}\` as groupId 
             FROM \`${sheet.tableName}\` 
             WHERE \`${groupIdCol}\` IN (${placeholders})`,
            groupIdList
          );

          for (const row of rows as { carId: string; groupId: string }[]) {
            if (row.carId) {
              carIds.add(row.carId);
              
              const existing = groupToCarMapping.get(row.groupId) || [];
              existing.push(row.carId);
              groupToCarMapping.set(row.groupId, existing);
            }
          }
        } catch (error) {
          console.error(`Error searching in ${sheet.tableName}:`, error);
        }
      }
    }

    console.log(`Found ${carIds.size} unique CarIds from group ID lookup`);

    // Step 3: Get car details from CarId sheet
    const carDetails: Map<string, Record<string, unknown>> = new Map();

    if (carIds.size > 0 && sheetsByType.carId.length > 0) {
      for (const sheet of sheetsByType.carId) {
        try {
          // Get column names
          const [columns] = await pool.execute(`
            SELECT COLUMN_NAME 
            FROM INFORMATION_SCHEMA.COLUMNS 
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME != 'row_index'
            ORDER BY ORDINAL_POSITION
          `, [sheet.tableName]);
          
          const colNames = (columns as { COLUMN_NAME: string }[]).map(c => c.COLUMN_NAME);
          
          // Find carid column
          const carIdCol = colNames.find(c => c.toLowerCase().includes('car') || c.toLowerCase().includes('id'));
          
          if (!carIdCol) continue;

          // Search for each carId
          const carIdList = Array.from(carIds);
          const placeholders = carIdList.map(() => '?').join(',');
          
          const [rows] = await pool.execute(
            `SELECT * FROM \`${sheet.tableName}\` WHERE \`${carIdCol}\` IN (${placeholders})`,
            carIdList
          );

          for (const row of rows as Record<string, unknown>[]) {
            const carId = String(row[carIdCol]);
            // Remove row_index from results
            const { row_index, ...carData } = row;
            carDetails.set(carId, carData);
          }
        } catch (error) {
          console.error(`Error searching in ${sheet.tableName}:`, error);
        }
      }
    }

    // Build final results
    const searchTime = Date.now() - startTime;

    // Group results by part number
    const resultsByPartNumber = new Map<string, { groupIds: Set<string>; carIds: Set<string> }>();
    
    for (const match of partNumberMatches) {
      if (!resultsByPartNumber.has(match.partNumber)) {
        resultsByPartNumber.set(match.partNumber, { groupIds: new Set(), carIds: new Set() });
      }
      
      const entry = resultsByPartNumber.get(match.partNumber)!;
      entry.groupIds.add(match.groupId);
      
      const carsForGroup = groupToCarMapping.get(match.groupId) || [];
      carsForGroup.forEach(carId => entry.carIds.add(carId));
    }

    // Convert to result array
    for (const [pn, data] of resultsByPartNumber) {
      const carIdArray = Array.from(data.carIds);
      results.push({
        partNumber: pn,
        groupIds: Array.from(data.groupIds),
        carIds: carIdArray,
        cars: carIdArray.map(cid => carDetails.get(cid) || { carId: cid }).slice(0, 100)
      });
    }

    return NextResponse.json({
      query: partNumber,
      searchTime,
      totalPartNumbers: results.length,
      totalGroupIds: groupIds.size,
      totalCarIds: carIds.size,
      results: results.slice(0, 50) // Limit to 50 part number matches
    });

  } catch (error) {
    console.error('Search error:', error);
    return NextResponse.json(
      { error: `Search failed: ${error instanceof Error ? error.message : 'Unknown error'}` },
      { status: 500 }
    );
  }
}

