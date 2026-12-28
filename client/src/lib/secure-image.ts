// Helper function to create secure image URLs with user authentication
// Convert Cloudinary HEIC/HEIF assets to a format desktop browsers can render.
function getBrowserSafeCloudinaryUrl(imageUrl: string): string {
  if (!/\.(heic|heif)(?:[?#]|$)/i.test(imageUrl)) return imageUrl;

  return imageUrl.replace(
    "/image/upload/",
    "/image/upload/f_jpg,q_auto/",
  );
}

export function createImageThumbnailUrl(file: File, maxDimension = 400): Promise<string | null> {
  if (!file.type.startsWith('image/')) return Promise.resolve(null);

  const sourceUrl = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      const scale = Math.min(1, maxDimension / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));

      const context = canvas.getContext('2d');
      if (!context) {
        URL.revokeObjectURL(sourceUrl);
        resolve(null);
        return;
      }

      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((webpBlob) => {
        if (webpBlob) {
          URL.revokeObjectURL(sourceUrl);
          resolve(URL.createObjectURL(webpBlob));
          return;
        }

        canvas.toBlob((jpegBlob) => {
          URL.revokeObjectURL(sourceUrl);
          resolve(jpegBlob ? URL.createObjectURL(jpegBlob) : null);
        }, 'image/jpeg', 0.85);
      }, 'image/webp', 0.82);
    };
    image.onerror = () => {
      URL.revokeObjectURL(sourceUrl);
      resolve(null);
    };
    image.src = sourceUrl;
  });
}

export function getSecureImageUrl(imageUrl: string | null | undefined): string | null {
  if (!imageUrl) return null;
  
  // Cloudinary URLs are already watermarked server-side for viewers.
  // Convert HEIC/HEIF uploads to JPEG because many desktop browsers cannot
  // decode HEIC in an <img>, even though iPhone browsers commonly can.
  if (imageUrl.includes('cloudinary.com') || imageUrl.includes('res.cloudinary.com')) {
    return getBrowserSafeCloudinaryUrl(imageUrl);
  }
  
  // Get user ID from localStorage for authentication
  const userString = localStorage.getItem("user") || "{}";
  const user = JSON.parse(userString);
  
  if (!user?.id) {
    console.warn("No user ID found for secure image access, returning original URL");
    return imageUrl; // Fallback to original URL if no user
  }
  
  // Protected image routes authenticate with a short-lived HttpOnly session
  // cookie; never place account identifiers in image URLs.
  if (imageUrl.includes('/api/secure-image/')) {
    return imageUrl;
  }
  
  // Memories are freely accessible - don't convert to secure URLs
  if (imageUrl.includes('/uploads/memories/')) {
    return imageUrl; // Return original URL for direct access
  }
  
  if (imageUrl.includes('/uploads/yearbooks/')) {
    const filename = imageUrl.split('/').pop();
    return `/api/secure-image/yearbooks/${filename}`;
  }
  
  if (imageUrl.includes('/uploads/accreditation/')) {
    const filename = imageUrl.split('/').pop();
    return `/api/secure-image/accreditation/${filename}?userId=${user.id}`;
  }
  
  // Return original URL for other cases
  return imageUrl;
}

// Helper function for public front cover images (no authentication required)
export function getPublicFrontCoverUrl(imageUrl: string | null | undefined): string | null {
  if (!imageUrl) return null;
  
  // Front covers are publicly accessible - return the URL directly
  // No authentication needed since yearbook front covers are meant to be visible for purchase decisions
  return getBrowserSafeCloudinaryUrl(imageUrl);
}

// Helper function for public memory images (no authentication required)
export function getPublicMemoryUrl(imageUrl: string | null | undefined): string | null {
  if (!imageUrl) return null;
  
  // Cloudinary URLs are already publicly accessible
  if (imageUrl.includes('cloudinary.com') || imageUrl.includes('res.cloudinary.com')) {
    return getBrowserSafeCloudinaryUrl(imageUrl);
  }
  
  // Local upload URLs are also publicly accessible for memories
  // Memory images are meant to be visible to all authenticated users
  return imageUrl;
}