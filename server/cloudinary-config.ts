import { v2 as cloudinary } from 'cloudinary';
import { open } from 'node:fs/promises';
import { queryClient } from './db';

// Configure Cloudinary with environment variables
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true
});

// Test configuration on startup
export const testCloudinaryConnection = async (): Promise<boolean> => {
  if (
    !process.env.CLOUDINARY_CLOUD_NAME ||
    !process.env.CLOUDINARY_API_KEY ||
    !process.env.CLOUDINARY_API_SECRET
  ) {
    console.warn('Cloudinary is not configured; image uploads are disabled until its environment variables are added.');
    return false;
  }

  try {
    await cloudinary.api.ping();
    console.log('✅ Cloudinary connection successful');
    return true;
  } catch (error) {
    console.error('❌ Cloudinary connection failed:', error);
    return false;
  }
};

// Upload image to Cloudinary
export const uploadToCloudinary = async (
  filePath: string,
  folder: string,
  options: any = {}
): Promise<{ url: string; publicId: string; secureUrl: string }> => {
  try {
    const result = await cloudinary.uploader.upload(filePath, {
      folder,
      resource_type: 'auto',
      ...options
    });
    
    return {
      url: result.url,
      secureUrl: result.secure_url,
      publicId: result.public_id
    };
  } catch (error) {
    console.error('❌ Cloudinary upload failed:', error);
    throw new Error('Failed to upload to Cloudinary');
  }
};

// Build a durable HTTPS delivery URL for an existing public Cloudinary asset.
export const generateCloudinaryUrl = (
  publicId: string,
  options: any = {}
): string => {
  return cloudinary.url(publicId, {
    secure: true,
    ...options
  });
};

// Upload secured yearbook content page to Cloudinary with authenticated access
export const uploadSecureYearbookPage = async (
  filePath: string,
  folder: string,
  options: any = {}
): Promise<{ url: string; publicId: string; secureUrl: string }> => {
  try {
    const result = await cloudinary.uploader.upload(filePath, {
      folder,
      resource_type: 'auto',
      type: 'authenticated', // Authenticated type for restricted access
      ...options
    });
    
    return {
      url: result.url,
      secureUrl: result.secure_url,
      publicId: result.public_id
    };
  } catch (error) {
    console.error('❌ Cloudinary secure upload failed:', error);
    throw new Error('Failed to upload secured page to Cloudinary');
  }
};

// Upload PDF and convert each page to individual images
// Strategy: Upload as public first to enable transformation, extract pages as authenticated assets, then delete public source
export const uploadPdfToCloudinary = async (
  filePath: string,
  folder: string,
  useAuthenticated: boolean = true
): Promise<{ pages: Array<{ url: string; publicId: string; secureUrl: string; pageNumber: number }>; pdfPublicId: string }> => {
  let tempPdfPublicId: string | null = null;
  const uploadedPageAssets: string[] = [];
  
  try {
    // Reject mislabeled and truncated files before sending them to Cloudinary.
    // Only bounded header/tail windows are read, even for large PDFs.
    const pdfHandle = await open(filePath, "r");
    try {
      const stats = await pdfHandle.stat();
      if (stats.size < 16) throw new Error("The uploaded file is too small to be a valid PDF.");
      const header = Buffer.alloc(8);
      await pdfHandle.read(header, 0, header.length, 0);
      if (!header.toString("ascii").startsWith("%PDF-")) {
        throw new Error("The uploaded file is not a valid PDF document.");
      }
      const tailLength = Math.min(2048, stats.size);
      const tail = Buffer.alloc(tailLength);
      await pdfHandle.read(tail, 0, tailLength, stats.size - tailLength);
      if (!tail.toString("latin1").includes("%%EOF")) {
        throw new Error("The PDF appears incomplete or truncated. Please export it again and retry.");
      }
    } finally {
      await pdfHandle.close();
    }

    console.log(`📄 Uploading PDF to Cloudinary: ${filePath}`);
    
    // Step 1: Upload PDF as PUBLIC first (required for transformation access)
    // Using upload_large for files > 10MB
    const tempPdfResult: any = await new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_large(filePath, {
        folder: `${folder}/temp_pdf`,
        resource_type: 'auto',
        access_mode: 'public',
        chunk_size: 6000000, // 6MB chunks
        format: 'pdf'
      }, (error: any, result: any) => {
        if (error) reject(error);
        else resolve(result);
      });
    });

    console.log('📋 Upload result public_id:', tempPdfResult.public_id);
    tempPdfPublicId = tempPdfResult.public_id;
    
    if (!tempPdfPublicId) {
      throw new Error('Failed to get public_id from Cloudinary upload result');
    }
    
    console.log(`✅ Temp PDF uploaded: ${tempPdfPublicId}`);

    // Step 2: Read page count from the upload response when available.
    // This avoids an extra Cloudinary Admin API round trip for the common case.
    // Fall back to the resource lookup for accounts/responses that omit page metadata.
    let pageCount = Number(tempPdfResult.pages) || 0;
    if (!Number.isInteger(pageCount) || pageCount < 1) {
      try {
        const pdfInfo = await cloudinary.api.resource(tempPdfPublicId, {
          resource_type: 'image',
          pages: true
        });
        pageCount = Number(pdfInfo.pages) || 0;
      } catch (error) {
        console.error('❌ Could not retrieve PDF page count from Cloudinary:', error);
        throw new Error(`Could not determine the PDF page count: ${(error as Error).message}`);
      }
    }
    if (!Number.isInteger(pageCount) || pageCount < 1) {
      throw new Error('Cloudinary did not return a valid PDF page count.');
    }
    // Protect the service from unexpectedly large PDFs that could monopolize
    // the request and exhaust Cloudinary transformation capacity.
    const configuredMaxPages = Number(process.env.YEARBOOK_PDF_MAX_PAGES || 500);
    const maxPages = Number.isInteger(configuredMaxPages) ? Math.max(1, Math.min(500, configuredMaxPages)) : 500;
    if (pageCount > maxPages) {
      throw new Error(`PDF contains ${pageCount} pages; the maximum supported upload is ${maxPages} pages.`);
    }
    console.log(`📊 PDF has ${pageCount} page(s)`);

    // Step 3: Extract each page as a separate asset. Process a small batch
    // concurrently to reduce total upload time without overwhelming Cloudinary.
    // Promise.allSettled waits for every upload in the current batch to finish
    // before propagating an error, so cleanup cannot race active uploads.
    const pages: Array<{ url: string; secureUrl: string; publicId: string; pageNumber: number }> = [];
    // Track each successful upload immediately so a sibling failure in the same
    // concurrent batch cannot hide an asset from rollback cleanup.
    const configuredBatchSize = Number(process.env.YEARBOOK_PDF_CONVERSION_CONCURRENCY || 3);
    const pageBatchSize = Number.isInteger(configuredBatchSize) ? Math.max(1, Math.min(5, configuredBatchSize)) : 3;

    for (let batchStart = 1; batchStart <= pageCount; batchStart += pageBatchSize) {
      const batchEnd = Math.min(batchStart + pageBatchSize - 1, pageCount);
      const batchResults = await Promise.allSettled(
        Array.from({ length: batchEnd - batchStart + 1 }, async (_, batchOffset) => {
          const pageNumber = batchStart + batchOffset;

          try {
            // Generate URL for this specific page from the public PDF.
            // Keep the existing dimensions and quality to protect text clarity.
            const pageUrl = cloudinary.url(tempPdfPublicId, {
              resource_type: 'image',
              format: 'jpg',
              page: pageNumber,
              width: 1800,
              height: 2400,
              crop: 'limit',
              quality: 82,
              secure: true
            });

            // Covers are public; interior pages stay authenticated.
            const shouldAuthenticatePage = useAuthenticated && pageNumber !== 1 && pageNumber !== pageCount;
            // Retry transient Cloudinary conversion/upload failures. Each attempt
            // uses the same deterministic page identity within this upload run.
            let uploadedPage: any;
            let lastUploadError: unknown;
            const pagePublicId = `page_${pageNumber}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            for (let attempt = 1; attempt <= 3; attempt++) {
              try {
                uploadedPage = await cloudinary.uploader.upload(pageUrl, {
                  folder: folder,
                  resource_type: 'image',
                  format: 'jpg',
                  type: shouldAuthenticatePage ? 'authenticated' : 'upload',
                  public_id: pagePublicId,
                  overwrite: true
                });
                break;
              } catch (uploadError) {
                lastUploadError = uploadError;
                if (attempt < 3) {
                  await new Promise(resolve => setTimeout(resolve, 750 * attempt));
                }
              }
            }
            if (!uploadedPage?.public_id) {
              throw new Error(`Cloudinary upload failed after 3 attempts: ${(lastUploadError as Error)?.message || "unknown error"}`);
            }

            uploadedPageAssets.push(uploadedPage.public_id);

            console.log(`✅ Page ${pageNumber}/${pageCount} converted: ${uploadedPage.public_id}`);

            return {
              url: uploadedPage.url,
              secureUrl: uploadedPage.secure_url,
              publicId: uploadedPage.public_id,
              pageNumber
            };
          } catch (pageError) {
            console.error(`❌ Failed to convert page ${pageNumber}:`, pageError);
            throw new Error(`Failed to convert page ${pageNumber} of PDF`);
          }
        })
      );

      // Wait for every upload in the batch. If any failed, retain the fulfilled
      // assets in uploadedPageAssets so the outer catch can remove them all.
      const failedPage = batchResults.find(
        (result): result is PromiseRejectedResult => result.status === "rejected"
      );
      if (failedPage) {
        throw failedPage.reason;
      }

      // Batches are processed in order, and allSettled preserves input order,
      // so the final page array matches the source PDF.
      pages.push(
        ...batchResults.map(result => (result as PromiseFulfilledResult<typeof pages[number]>).value)
      );
    }

    console.log(`✅ All ${pageCount} pages converted successfully`);

    // Step 4: Delete the temporary public PDF
    if (tempPdfPublicId) {
      try {
        await deleteFromCloudinary(tempPdfPublicId, 'image');
        console.log(`🗑️  Deleted temporary PDF: ${tempPdfPublicId}`);
      } catch (cleanupError) {
        console.warn('⚠️  Could not delete temporary PDF:', cleanupError);
        // Don't fail the whole operation if cleanup fails
      }
    }

    return { 
      pages,
      pdfPublicId: tempPdfPublicId || 'unknown' // Return the temp ID for reference even though it's deleted
    };
  } catch (error) {
    // Roll back every extracted page asset created by this operation, including
    // successful uploads from a partially failed concurrent batch.
    // Covers and interior pages use different Cloudinary delivery types;
    // deleteFromCloudinary tries both for each public ID.
    const uploadedPageIds = new Set(uploadedPageAssets);
    for (const publicId of uploadedPageIds) {
      try {
        await deleteFromCloudinary(publicId, "image");
      } catch (cleanupError) {
        console.warn(`⚠️ Could not clean up extracted PDF page ${publicId}:`, cleanupError);
      }
    }

    // Clean up temporary PDF on error
    if (tempPdfPublicId) {
      try {
        await deleteFromCloudinary(tempPdfPublicId, 'image');
        console.log(`🗑️  Cleaned up temporary PDF after error: ${tempPdfPublicId}`);
      } catch (cleanupError) {
        console.warn('⚠️  Could not clean up temporary PDF:', cleanupError);
      }
    }
    
    console.error('❌ PDF upload to Cloudinary failed:', error);
    throw new Error(`Failed to upload PDF to Cloudinary: ${(error as Error).message}`);
  }
};

// Generate watermarked URL for viewer access
export const generateWatermarkedUrl = (
  publicId: string,
  options: any = {}
): string => {
  return cloudinary.url(publicId, {
    transformation: [
      {
        overlay: {
          font_family: "Arial",
          font_size: 24,
          font_weight: "bold",
          text: encodeURIComponent("© Yearbuk") // URL encode special characters
        },
        gravity: "south_east",
        opacity: 40,
        x: 15,
        y: 15,
        color: "#FFFFFF"
      }
    ],
    secure: true,
    ...options
  });
};

// Persist cleanup failures so they can be retried after this process exits.
const enqueueCloudinaryCleanup = async (publicId: string, resourceType: "image" | "raw" | "video", error: string) => {
  try {
    await queryClient`
      INSERT INTO cloudinary_cleanup_queue (public_id, resource_type, last_error)
      VALUES (${publicId}, ${resourceType}, ${error.slice(0, 2000)})
      ON CONFLICT (public_id, resource_type)
      DO UPDATE SET
        next_attempt_at = LEAST(cloudinary_cleanup_queue.next_attempt_at, NOW()),
        last_error = EXCLUDED.last_error
    `;
    console.warn(`📥 Queued Cloudinary cleanup for later retry: ${publicId}`);
  } catch (queueError) {
    // The original deletion failure is already logged. Keep this separate so a
    // missing/unavailable database never hides the Cloudinary cleanup problem.
    console.error(`❌ Could not persist Cloudinary cleanup job for ${publicId}:`, queueError);
  }
};

// Delete resource from Cloudinary
export const deleteFromCloudinary = async (
  publicId: string,
  resourceType: "image" | "raw" | "video" = "image"
): Promise<boolean> => {
  // Yearbook interior pages are authenticated assets, while covers are
  // ordinary uploads. Try both delivery types and retry transient API failures
  // with backoff before reporting cleanup as unsuccessful.
  const deliveryTypes = ["upload", "authenticated"] as const;
  const maxAttemptsPerType = 4;
  const notFoundTypes = new Set<string>();

  for (const type of deliveryTypes) {
    for (let attempt = 1; attempt <= maxAttemptsPerType; attempt++) {
      try {
        const result = await cloudinary.uploader.destroy(publicId, {
          resource_type: resourceType,
          type,
          invalidate: true,
        });

        if (result?.result === "ok") {
          console.log(`✅ Deleted from Cloudinary (${type}): ${publicId}`);
          return true;
        }

        // "not found" means this is probably the other delivery type, so
        // move on rather than retrying a deletion that cannot succeed here.
        if (result?.result === "not found") {
          notFoundTypes.add(type);
          break;
        }

        if (attempt === maxAttemptsPerType) {
          console.warn(
            `⚠️ Cloudinary deletion did not succeed for ${publicId} (${type}) after ${maxAttemptsPerType} attempts:`,
            result?.result
          );
          break;
        }
      } catch (error) {
        if (attempt === maxAttemptsPerType) {
          console.warn(
            `⚠️ Cloudinary deletion request failed for ${publicId} (${type}) after ${maxAttemptsPerType} attempts:`,
            error
          );
          break;
        }
      }

      // Exponential backoff: 1s, 2s, then 4s between attempts.
      await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** (attempt - 1)));
    }
  }

  // Missing from both delivery types means the asset is already gone.
  if (notFoundTypes.size === deliveryTypes.length) {
    console.log(`ℹ️ Cloudinary asset already absent: ${publicId}`);
    return true;
  }

  const failureMessage = `Cloudinary asset could not be deleted after retries: ${publicId}`;
  console.error(`❌ ${failureMessage}`);
  await enqueueCloudinaryCleanup(publicId, resourceType, failureMessage);
  return false;
};

// Process a small, claimed batch. The database lock prevents multiple Render
// instances from working the same row, while stale locks recover after crashes.
export const processPendingCloudinaryCleanups = async (batchSize = 10): Promise<number> => {
  const safeBatchSize = Math.max(1, Math.min(50, Math.floor(batchSize)));
  const claimed = await queryClient`
    WITH due_jobs AS (
      SELECT id
      FROM cloudinary_cleanup_queue
      WHERE next_attempt_at <= NOW()
        AND (locked_at IS NULL OR locked_at < NOW() - INTERVAL '10 minutes')
      ORDER BY next_attempt_at ASC, created_at ASC
      FOR UPDATE SKIP LOCKED
      LIMIT ${safeBatchSize}
    )
    UPDATE cloudinary_cleanup_queue AS jobs
    SET locked_at = NOW()
    FROM due_jobs
    WHERE jobs.id = due_jobs.id
    RETURNING jobs.id, jobs.public_id, jobs.resource_type, jobs.attempts
  `;

  let completed = 0;
  for (const job of claimed) {
    const deleted = await deleteFromCloudinary(
      job.public_id,
      job.resource_type as "image" | "raw" | "video"
    );

    if (deleted) {
      await queryClient`DELETE FROM cloudinary_cleanup_queue WHERE id = ${job.id}`;
      completed++;
      continue;
    }

    const nextAttempt = Number(job.attempts ?? 0) + 1;
    // Cap the delay at six hours; the job remains durable until deletion works.
    const delayMs = Math.min(6 * 60 * 60 * 1000, 60 * 1000 * 2 ** Math.min(nextAttempt - 1, 8));
    await queryClient`
      UPDATE cloudinary_cleanup_queue
      SET attempts = ${nextAttempt},
          next_attempt_at = ${new Date(Date.now() + delayMs)},
          locked_at = NULL,
          last_error = 'Cloudinary deletion failed during background retry'
      WHERE id = ${job.id}
    `;
  }

  if (claimed.length > 0) {
    console.log(`Cloudinary cleanup queue: processed ${claimed.length}, deleted ${completed}, remaining failures ${claimed.length - completed}`);
  }
  return completed;
};

// Generate organized folder path for uploads
export const generateFolderPath = (
  schoolName: string,
  schoolCode: string,
  category: 'yearbooks' | 'memories' | 'logo' | 'accreditation',
  year?: number
): string => {
  // Sanitize school name: remove spaces and special characters
  const safeSchoolName = schoolName.replace(/\s+/g, '').replace(/[^a-zA-Z0-9]/g, '');
  
  // Build folder path
  let folderPath = `yearbuk_uploads/${safeSchoolName}_${schoolCode}/${category}`;
  
  // Add year if provided (for yearbooks and memories)
  if (year) {
    folderPath += `/${year}`;
  }
  
  return folderPath;
};

// Delete all assets for a school (when school is deleted)
export const deleteSchoolAssets = async (
  schoolName: string,
  schoolCode: string
): Promise<{ success: boolean; deletedCount: number; errors: string[] }> => {
  try {
    const safeSchoolName = schoolName.replace(/\s+/g, '').replace(/[^a-zA-Z0-9]/g, '');
    const folderPrefix = `yearbuk_uploads/${safeSchoolName}_${schoolCode}`;
    
    console.log(`🗑️ Starting deletion of all assets for school: ${schoolName} (${schoolCode})`);
    console.log(`📁 Folder prefix: ${folderPrefix}`);
    
    let deletedCount = 0;
    const errors: string[] = [];
    
    // Search for all resources in the school's folder
    try {
      const result = await cloudinary.api.resources({
        type: 'upload',
        prefix: folderPrefix,
        max_results: 500 // Cloudinary max per request
      });
      
      if (result.resources && result.resources.length > 0) {
        console.log(`📦 Found ${result.resources.length} assets to delete`);
        
        // Delete each resource
        for (const resource of result.resources) {
          try {
            await cloudinary.uploader.destroy(resource.public_id, {
              resource_type: resource.resource_type || 'image'
            });
            deletedCount++;
          } catch (err) {
            const error = err as Error;
            errors.push(`Failed to delete ${resource.public_id}: ${error.message}`);
          }
        }
        
        // Delete the folder structure
        try {
          await cloudinary.api.delete_folder(folderPrefix);
        } catch (err) {
          // Folder deletion might fail if not empty, but that's okay
          const error = err as Error;
          console.log(`⚠️ Folder deletion skipped: ${error.message}`);
        }
      } else {
        console.log(`ℹ️ No assets found for school ${schoolName}`);
      }
      
      console.log(`✅ Cloudinary cleanup complete: ${deletedCount} assets deleted`);
      
      return {
        success: errors.length === 0,
        deletedCount,
        errors
      };
    } catch (apiError) {
      console.error(`❌ Cloudinary API error during cleanup:`, apiError);
      return {
        success: false,
        deletedCount,
        errors: [`API error: ${(apiError as Error).message}`]
      };
    }
  } catch (error) {
    console.error(`❌ Failed to delete school assets:`, error);
    return {
      success: false,
      deletedCount: 0,
      errors: [(error as Error).message]
    };
  }
};

// Generate signed URL with expiration for secure access
export const generateSignedUrl = (
  publicId: string,
  options: {
    expirySeconds?: number;
    transformation?: any[];
    width?: number;
    height?: number;
    crop?: string;
    resourceType?: 'image' | 'raw' | 'video';
  } = {}
): string => {
  const expirySeconds = options.expirySeconds || parseInt(process.env.SIGNED_URL_EXPIRY || '300');
  const expiryTimestamp = Math.floor(Date.now() / 1000) + expirySeconds;
  
  return cloudinary.url(publicId, {
    sign_url: true,
    type: 'authenticated',
    resource_type: options.resourceType || 'image',
    secure: true,
    expires_at: expiryTimestamp,
    transformation: options.transformation,
    width: options.width,
    height: options.height,
    crop: options.crop
  });
};

// Generate multiple signed URLs for yearbook pages
export const generateSignedUrlsForPages = (
  publicIds: string[],
  expirySeconds?: number
): { publicId: string; signedUrl: string }[] => {
  return publicIds.map(publicId => ({
    publicId,
    signedUrl: generateSignedUrl(publicId, { expirySeconds })
  }));
};

export default cloudinary;
