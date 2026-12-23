        }
      }
      
      // Check if uploaded file is a PDF
      const isPdf = req.file.mimetype === 'application/pdf';
      
      if (isPdf) {
        // For content PDFs, check if pages already exist - only allow one PDF upload
        if (pageType === "content") {
          const existingPages = await storage.getYearbookPages(yearbookId);
          const hasContentPages = existingPages.some(p => p.pageType === "content" || p.pageType === "front_cover" || p.pageType === "back_cover");
          
          if (hasContentPages) {
            // Delete the uploaded PDF file
            await fs.unlink(path.join(process.cwd(), 'public/uploads/yearbooks', req.file.filename));
            
            return res.status(400).json({ 
              message: "A PDF has already been uploaded for this yearbook. Please delete all existing pages first before uploading a new PDF.",
              error: "PDF_ALREADY_EXISTS"
            });
          }
        }
        
        // Handle PDF upload using Cloudinary
        console.log('Processing PDF upload via Cloudinary:', req.file.filename);
        
        const uploadedPdfPath = path.join(process.cwd(), 'public/uploads/yearbooks', req.file.filename);
        
        let uploadedPdfPages: Array<{ publicId: string }> = [];
        let pageRecordsCreated = false;

        try {
          // Get yearbook and school info for organized folder structure
          const yearbook = await storage.getYearbookById(yearbookId);
          if (!yearbook) {
            throw new Error('Yearbook not found');
          }
          const school = await storage.getSchool(yearbook.schoolId);
          if (!school) {
            throw new Error('School not found');
          }
          
          // Generate organized folder path
          const folderPath = generateFolderPath(
            school.name,
            school.schoolCode,
            'yearbooks',
            yearbook.year
          );
          
          // Upload PDF to Cloudinary and convert all pages to individual images
          const { pages, pdfPublicId } = await uploadPdfToCloudinary(
            uploadedPdfPath,
            folderPath
          );
          uploadedPdfPages = pages;
          
          // Generate a unique batch ID for this PDF upload (includes PDF source ID for deletion)
          const pdfUploadBatchId = `pdf-${Date.now()}-${Math.random().toString(36).substring(2, 9)}-${pdfPublicId}`;
          
          // Determine the next content-page number once instead of querying the
          // database separately for every page extracted from this PDF.
          const existingYearbookPages = await storage.getYearbookPages(yearbookId);
          let nextContentPageNumber = existingYearbookPages
            .filter(page => page.pageType === "content")
            .reduce((max, page) => Math.max(max, Number(page.pageNumber) || 0), 0) + 1;

          // Build all page records in memory, then insert them in one database operation.
          // This preserves extracted PDF order while avoiding one INSERT per page.
          const pageRecords = [];
          for (let i = 0; i < pages.length; i++) {
            const pageData = pages[i];
            let currentPageType = pageType;
            let currentTitle = title;

            if (pageType === "front_cover") {
              currentPageType = "front_cover";
              currentTitle = title + " - Cover";
            } else if (pageType === "back_cover") {
              currentPageType = "back_cover";
              currentTitle = title + " - Back Cover";
            } else if (i === 0) {
              currentPageType = "front_cover";
              currentTitle = "Front Cover";
            } else if (i === pages.length - 1) {
              currentPageType = "back_cover";
              currentTitle = "Back Cover";
            } else {
              currentPageType = "content";
              currentTitle = "Page " + i;
            }

            const pageNumber = (currentPageType === "front_cover" || currentPageType === "back_cover")
              ? 0
              : nextContentPageNumber++;

            pageRecords.push({
              yearbookId,
              title: currentTitle,
              imageUrl: pageData.secureUrl,
              cloudinaryPublicId: pageData.publicId,
              pageType: currentPageType,
              pageNumber,
              status: "draft",
              pdfUploadBatchId,
            });

            if (pageType === "front_cover" && i === 0) break;
            if (pageType === "back_cover" && i === pages.length - 1) break;
          }

          const createdPages = await storage.createYearbookPages(pageRecords);
          pageRecordsCreated = true;

          // For content PDFs, automatically set front and back covers as DRAFTS
          if (pageType === "content" && createdPages.length >= 2) {
            const frontCover = createdPages[0];
            const backCover = createdPages[createdPages.length - 1];
            
            await storage.setDraftCovers(
              yearbookId,
              frontCover.imageUrl,
              backCover.imageUrl
            );
            
            console.log(`Auto-assigned DRAFT covers: front=${frontCover.imageUrl}, back=${backCover.imageUrl}`);
          }
          
          // Mark yearbook as having unsaved drafts
          await db.update(yearbooks)
            .set({ hasUnsavedDrafts: true })
            .where(eq(yearbooks.id, yearbookId));
          
          // Clean up original PDF file
          await fs.unlink(uploadedPdfPath);
          
          res.status(201).json({ 
            message: `PDF processed successfully via Cloudinary. Created ${createdPages.length} page(s).`,
            pages: createdPages,
            pagesCreated: createdPages.length,
            isPDFProcessed: true,
            coversAutoAssigned: pageType === "content" && createdPages.length >= 2,
            pdfUploadBatchId
          });
          
        } catch (error: any) {
          console.error('PDF processing error:', error);

          // If the database insert did not complete, none of these uploaded
          // page assets are referenced by yearbook records. Remove them to
          // avoid orphaned Cloudinary storage. Once records exist, preserve
          // their assets even if a later cover/draft update fails.
          if (!pageRecordsCreated && uploadedPdfPages.length > 0) {
            const cleanupResults = await Promise.allSettled(
              uploadedPdfPages.map(page => deleteFromCloudinary(page.publicId, "image"))
            );
            cleanupResults.forEach((result, index) => {
              if (result.status === "rejected" || result.value === false) {
                console.warn(
                  `Could not clean up orphaned PDF page asset: ${uploadedPdfPages[index].publicId}`,
                  result.status === "rejected" ? result.reason : undefined
                );
              }
            });
          }

          // Clean up PDF file on error
          try {
            await fs.unlink(uploadedPdfPath);
          } catch (cleanupError) {
            console.warn('Could not clean up PDF file:', cleanupError);
          }
          
          return res.status(500).json({ 
            message: "Failed to process PDF via Cloudinary. Please try again or upload individual image files.",
            error: error.message 
          });
        }
        
      } else {