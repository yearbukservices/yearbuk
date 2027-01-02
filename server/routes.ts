import type { Express } from "express";
import express, { Request } from "express";
import { createServer, type Server } from "http";
import multer from "multer";
import path from "path";
import { promises as fs } from "fs";
import * as fsSync from "fs";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { storage } from "./storage";
import {
  insertUserSchema,
  insertSchoolSchema,
  insertMemorySchema,
  insertPublicUploadLinkSchema,
  insertSchoolGalleryImageSchema,
  insertRecentSearchSchema,
  insertCommunityGroupSchema,
  passwordResetTokens,
  users,
  schools,
  cartItems,
  organizations,
  organizationMemberships,
  organizationAffiliationRequests,
  organizationAffiliations,
  notifications,
  communityGroups,
  communityGroupMemberships,
  organizationBooks,
  yearbooks,
  yearbookPages,
  memories,
  publicationEntitlements,
  yearbookPriceHistory,
  tableOfContents,
  paymentRecords,
  publicationTransactionItems,
  yearbookCodes,
  publisherAgreementVersions,
  publisherAgreementAcceptances,
} from "@shared/schema";
import { and, eq, sql, ilike, or, inArray, desc } from "drizzle-orm";
import crypto from "crypto";
import { verifyAuthToken } from "./auth-token";

// Database connection for direct queries
const connectionString = process.env.DATABASE_URL!;
const queryClient = postgres(connectionString);
const db = drizzle(queryClient);

// Bounded in-process cache for legacy local-file preview derivatives. The key
// includes the source file's mtime and size, so replacing a page invalidates
// its cached blur without adding database fields or relying on Render disks.
const blurredYearbookPreviewCache = new Map<string, { version: string; buffer: Buffer }>();
const blurredYearbookPreviewInflight = new Map<string, Promise<Buffer>>();
const MAX_BLURRED_PREVIEW_CACHE_BYTES = 24 * 1024 * 1024;

const getCachedBlurredYearbookPreview = async (pageId: string, filePath: string): Promise<Buffer> => {
  const sourceStats = await fs.stat(filePath);
  const version = `${sourceStats.mtimeMs}:${sourceStats.ctimeMs}:${sourceStats.size}`;
  const cached = blurredYearbookPreviewCache.get(pageId);
  if (cached?.version === version) {
    blurredYearbookPreviewCache.delete(pageId);
    blurredYearbookPreviewCache.set(pageId, cached);
    return cached.buffer;
  }
  if (cached) blurredYearbookPreviewCache.delete(pageId);

  const inflightKey = `${pageId}:${version}`;
  const existingRequest = blurredYearbookPreviewInflight.get(inflightKey);
  if (existingRequest) return existingRequest;

  const processing = sharp(filePath)
    .rotate()
    .resize({ width: 900, height: 1200, fit: "inside", withoutEnlargement: true })
    .blur(55)
    .jpeg({ quality: 35 })
    .toBuffer();

  blurredYearbookPreviewInflight.set(inflightKey, processing);
  try {
    const buffer = await processing;
    if (buffer.byteLength <= MAX_BLURRED_PREVIEW_CACHE_BYTES) {
      let cachedBytes = Array.from(blurredYearbookPreviewCache.values())
        .reduce((total, entry) => total + entry.buffer.byteLength, 0);
      while (
        blurredYearbookPreviewCache.size > 0 &&
        cachedBytes + buffer.byteLength > MAX_BLURRED_PREVIEW_CACHE_BYTES
      ) {
        const oldestKey = blurredYearbookPreviewCache.keys().next().value;
        if (!oldestKey) break;
        const oldest = blurredYearbookPreviewCache.get(oldestKey);
        if (oldest) cachedBytes -= oldest.buffer.byteLength;
        blurredYearbookPreviewCache.delete(oldestKey);
      }
      blurredYearbookPreviewCache.set(pageId, { version, buffer });
    }
    return buffer;
  } finally {
    blurredYearbookPreviewInflight.delete(inflightKey);
  }
};
import { CURRENT_YEAR, MIN_FOUNDING_YEAR, BETA_VERSION } from "@shared/constants";
import { hashPassword, comparePassword } from "./password-utils";
import { issueAuthToken } from "./auth-token";
import { sendEmail } from "./utils/sendEmail";
import {
  createPasswordResetEmail,
  createPasswordChangedEmail,
  createVerificationEmail,
  createSchoolVerificationEmail,
  createSchoolApprovalEmail,
  createSchoolRejectionEmail,
  createTestEmail,
} from "./utils/emailTemplates";
import { uploadToCloudinary, uploadSecureYearbookPage, uploadPdfToCloudinary, deleteFromCloudinary, testCloudinaryConnection, generateFolderPath, deleteSchoolAssets, generateSignedUrl, generateSignedUrlsForPages, generateCloudinaryUrl } from "./cloudinary-config";
import { getImageUrl, getImageSrcSet } from "./watermark-service";
import sharp from "sharp";

// Force reload constants to avoid caching issues
console.log(`Server startup: CURRENT_YEAR = ${CURRENT_YEAR}`);

function getAppBaseUrl(req: Request): string {
  const forwardedHost = req.headers["x-forwarded-host"];
  const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.get("host");
  if (!host) {
    throw new Error("Unable to determine the application host for a verification link");
  }

  const forwardedProto = req.headers["x-forwarded-proto"];
  const protocol = (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto) || "https";
  return `${protocol.split(",")[0].trim()}://${host}`;
}

// Text formatting utility function for proper title case
const formatTitleCase = (text: string): string => {
  if (!text || typeof text !== 'string') return text;
  
  // Split by spaces and commas, preserving the separators
  return text.split(/(\s+|,\s*)/).map(part => {
    // Skip whitespace and comma separators
    if (/^\s*$/.test(part) || /^,\s*$/.test(part)) {
      return part;
    }
    
    // Convert to title case: first letter uppercase, rest lowercase
    return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
  }).join('');
};

// Helper function to parse user agent and track login
const trackLoginActivity = async (
  req: Request, 
  userId: string, 
  loginStatus: 'success' | 'failed', 
  failureReason?: string
) => {
  try {
    const userAgent = req.headers['user-agent'] || '';
    const ipAddress = req.ip || req.headers['x-forwarded-for']?.toString() || req.socket.remoteAddress || '';
    
    // Parse user agent for device/browser info
    let deviceType = 'desktop';
    let browser = 'Unknown';
    let os = 'Unknown';
    
    if (userAgent) {
      // Detect device type
      if (/mobile/i.test(userAgent)) deviceType = 'mobile';
      else if (/tablet|ipad/i.test(userAgent)) deviceType = 'tablet';
      
      // Detect browser
      if (/chrome/i.test(userAgent) && !/edg/i.test(userAgent)) browser = 'Chrome';
      else if (/safari/i.test(userAgent) && !/chrome/i.test(userAgent)) browser = 'Safari';
      else if (/firefox/i.test(userAgent)) browser = 'Firefox';
      else if (/edg/i.test(userAgent)) browser = 'Edge';
      else if (/opera|opr/i.test(userAgent)) browser = 'Opera';
      
      // Detect OS
      if (/windows/i.test(userAgent)) os = 'Windows';
      else if (/macintosh|mac os x/i.test(userAgent)) os = 'macOS';
      else if (/linux/i.test(userAgent)) os = 'Linux';
      else if (/android/i.test(userAgent)) os = 'Android';
      else if (/iphone|ipad|ipod/i.test(userAgent)) os = 'iOS';
    }
    
    // Track login activity
    await storage.createLoginActivity({
      userId,
      ipAddress,
      userAgent,
      deviceType,
      browser,
      os,
      loginStatus,
      failureReason,
    });
  } catch (error) {
    console.error('Error tracking login activity:', error);
  }
};

// Ensure upload directories exist
const ensureUploadDirs = async () => {
  const dirs = [
    'public/uploads/accreditation',
    'public/uploads/yearbooks', 
    'public/uploads/profiles',
    'public/uploads/memories',
    'public/uploads/logos'
  ];
  
  for (const dir of dirs) {
    try {
      await fs.mkdir(dir, { recursive: true });
    } catch (error) {
      // Directory might already exist, ignore error
    }
  }
};

// Normalize legacy local-memory paths before returning them to clients.
// Older records may contain /public/uploads/... while the current static route
// is mounted at /uploads/memories/....
const normalizeMemoryImageUrl = (imageUrl: string | null | undefined): string | null => {
  if (!imageUrl) return null;
  if (imageUrl.startsWith('/public/uploads/')) {
    return imageUrl.replace(/^\/public(?=\/uploads\/)/, '');
  }
  if (imageUrl.startsWith('public/uploads/')) {
    return `/${imageUrl.replace(/^public\//, '')}`;
  }
  if (imageUrl.startsWith('uploads/')) {
    return `/${imageUrl}`;
  }
  return imageUrl;
};

const isLocalMemoryImageUrl = (imageUrl: string | null | undefined): boolean => {
  const normalizedUrl = normalizeMemoryImageUrl(imageUrl);
  return normalizedUrl?.startsWith('/uploads/memories/') ?? false;
};

// Prefer durable Cloudinary assets when a legacy record still has a local URL.
const getMemoryImageUrl = (
  imageUrl: string | null | undefined,
  cloudinaryPublicId: string | null | undefined
): string | null => {
  if (cloudinaryPublicId && isLocalMemoryImageUrl(imageUrl)) {
    return generateCloudinaryUrl(cloudinaryPublicId);
  }
  return normalizeMemoryImageUrl(imageUrl);
};

// Extend Express Request type to include superAdmin and file
declare global {
  namespace Express {
    interface Request {
      superAdmin?: any;
      file?: Express.Multer.File;
    }
  }
}



// Super Admin Authentication Middleware
const requireSuperAdmin = async (req: any, res: any, next: any) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Super admin access denied' });
    }

    const userId = authHeader.substring(7); // Remove 'Bearer ' prefix
    const user = await storage.getUserById(userId);
    
    // Check both userType and role for super_admin access
    if (!user || (user.userType !== 'super_admin' && user.role !== 'super_admin')) {
      return res.status(403).json({ message: 'Super admin privileges required' });
    }

    req.superAdmin = user;
    next();
  } catch (error) {
    res.status(401).json({ message: 'Invalid authentication' });
  }
};

// Authentication Middleware - Extract user from request
const requireAuth = async (req: any, res: any, next: any) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const userId = authHeader.substring(7);
    const user = await storage.getUserById(userId);
    
    if (!user) {
      return res.status(401).json({ message: 'Invalid authentication' });
    }

    req.user = user;
    next();
  } catch (error) {
    res.status(401).json({ message: 'Invalid authentication' });
  }
};

const isPlatformSuperAdmin = (user: any): boolean =>
  Boolean(user && (user.userType === "super_admin" || user.role === "super_admin"));

const isUniqueConstraintViolation = (error: any): boolean => error?.code === "23505";

/**
 * Explicit allowlist for School-backed public Organization responses.
 * Never serialize a complete schools row: it contains payout credentials,
 * verification tokens, activation codes, and temporary administrator secrets.
 */
const toPublicSchoolProfile = (school: any) => ({
  id: school.id,
  organizationId: school.organizationId ?? null,
  organizationType: school.organizationType,
  username: school.username,
  name: school.name,
  address: school.address ?? null,
  country: school.country,
  state: school.state ?? null,
  city: school.city,
  email: school.email,
  phoneNumber: school.phoneNumber,
  website: school.website ?? null,
  yearFounded: school.yearFounded,
  logo: school.logo ?? null,
  coverPhoto: school.coverPhoto ?? null,
  motto: school.motto ?? null,
  aboutDescription: school.aboutDescription ?? null,
  approvalStatus: school.approvalStatus,
  createdAt: school.createdAt ?? null,
});


const isRegularUserAccount = (user: any): boolean =>
  Boolean(user && user.userType !== "school" && !isPlatformSuperAdmin(user) &&
    user.userType !== "deleted" && user.role !== "deleted");

// A publisher can accept purchases only when its Paystack subaccount exists
// and Paystack has activated it. Legacy publication sale flags are not an
// additional purchase gate for traditional Yearbooks.
const isSubaccountPurchaseReady = (school: any): boolean =>
  Boolean(school && !school.deletedAt &&
    typeof school.paystackSubaccountCode === "string" &&
    school.paystackSubaccountCode.trim() &&
    school.subaccountStatus === "active");

// Purge cart items for every organization that cannot accept payments.
// This runs before returning any user's cart, so cleanup is global.
const purgeUnavailablePublisherCarts = async (): Promise<void> => {
  await db.execute(sql`DELETE FROM ${cartItems}
    USING ${schools}
    WHERE ${cartItems.schoolId} = ${schools.id}
      AND (
        ${schools.deletedAt} IS NOT NULL
        OR ${schools.subaccountStatus} IS DISTINCT FROM 'active'
        OR ${schools.paystackSubaccountCode} IS NULL
        OR btrim(${schools.paystackSubaccountCode}) = ''
      )`);
};

const purgeSchoolCartItems = async (schoolId: string): Promise<void> => {
  await db.delete(cartItems).where(eq(cartItems.schoolId, schoolId));
};

// Organization membership is the authority for organization-level dashboard access.
// Legacy school administrators remain supported while schoolId-based features are migrated.
const hasSchoolManagementAccess = async (
  user: any,
  schoolId: string,
  allowedRoles: string[] = ["owner", "admin", "yearbook_manager"]
): Promise<boolean> => {
  if (!user || !schoolId) return false;
  if (isPlatformSuperAdmin(user)) return true;

  const school = await storage.getSchoolById(schoolId);
  if (!school || school.deletedAt) return false;
  // Retain a narrow fallback only for pre-migration schools that have no canonical Organization yet.
  // The original school administrator identity remains a valid manager for
  // its linked school during the staged organization-account transition.
  if (user.userType === "school" && user.schoolId === schoolId) return true;
  if (!school.organizationId) {
    return false;
  }

  const memberships = await db.select({ role: organizationMemberships.role })
    .from(organizationMemberships)
    .innerJoin(schools, eq(schools.organizationId, organizationMemberships.organizationId))
    .where(and(
      eq(schools.id, schoolId),
      eq(organizationMemberships.userId, user.id),
      eq(organizationMemberships.status, "active")
    ));
  return memberships.some((membership: any) => allowedRoles.includes(membership.role));
};

// Shared yearbook content authorization used by both API routes and image delivery.
const canAccessYearbook = async (user: any, schoolId: string, year: number, yearbookOverride?: any): Promise<boolean> => {
  if (!user) return false;
  if (BETA_VERSION) return true;
  const yearbook = yearbookOverride ?? (await db.select().from(yearbooks).where(and(
    eq(yearbooks.schoolId, schoolId),
    eq(yearbooks.year, year),
    eq(yearbooks.isPublished, true),
  )).limit(1))[0];
  const school = await storage.getSchoolById(schoolId);
  if (!school) return false;

  if (!school.deletedAt && school.organizationId) {
    const memberships = await db.select().from(organizationMemberships)
      .where(eq(organizationMemberships.userId, user.id));
    if (memberships.some((membership: any) =>
      membership.organizationId === school.organizationId &&
      membership.status === "active" &&
      ["owner", "admin", "yearbook_manager"].includes(membership.role)
    )) return true;
  }

  if (user.userType === "school" || isPlatformSuperAdmin(user) || !yearbook?.id) return false;

  // A Yearbook may have more than one linked publication record (for example,
  // after being re-listed). Match the purchaser's entitlement against every
  // publication linked to this exact Yearbook instead of choosing an arbitrary row.
  const [freePublication] = await db.select({ id: organizationBooks.id })
    .from(organizationBooks)
    .where(and(
      eq(organizationBooks.yearbookId, yearbook.id),
      inArray(organizationBooks.bookType, ["yearbook", "other"]),
      eq(organizationBooks.status, "published"),
      eq(organizationBooks.isAvailableForSale, true),
      eq(organizationBooks.isActive, true),
    )).limit(1);

  // Free access exists only while the organization keeps the publication published and available.
  // Paid entitlements survive delisting/deletion of the publication.
  if (!school.deletedAt && yearbook.isFree && freePublication) return true;

  const [entitlement] = await db.select({ id: publicationEntitlements.id })
    .from(publicationEntitlements)
    .innerJoin(organizationBooks, eq(publicationEntitlements.organizationBookId, organizationBooks.id))
    .where(and(
      eq(publicationEntitlements.userId, user.id),
      eq(organizationBooks.yearbookId, yearbook.id),
      inArray(organizationBooks.bookType, ["yearbook", "other"]),
      sql`${publicationEntitlements.revokedAt} IS NULL`,
    )).limit(1);
  return !!entitlement;
};

const getYearbookImageSessionUser = async (
  req: any,
  cookieName = "yearbook_image_session"
): Promise<any | undefined> => {
  // Authorization carries the signed application token, not a raw user ID.
  // Resolve both supported session transports through the same signature,
  // expiry, account-status, and auth-version validation.
  // The global auth middleware has already verified the signed token before
  // translating Authorization into a legacy internal user ID. Prefer that
  // trusted user object; native image requests still authenticate via cookie.
  if (req.authenticatedUser) return req.authenticatedUser;

  const authHeader = req.headers.authorization;
  const bearerToken = typeof authHeader === "string" && authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  const cookieHeader = typeof req.headers.cookie === "string" ? req.headers.cookie : "";
  const sessionCookie = cookieHeader
    .split(";")
    .map((part: string) => part.trim())
    .find((part: string) => part.startsWith(`${cookieName}=`));
  const cookieToken = sessionCookie ? sessionCookie.slice(cookieName.length + 1) : "";
  const claims = verifyAuthToken(bearerToken || cookieToken);
  if (!claims) return undefined;

  const user = await storage.getUserById(claims.userId);
  if (
    !user ||
    user.userType === "deleted" ||
    user.role === "deleted" ||
    Number(user.authVersion ?? 0) !== claims.authVersion
  ) return undefined;

  return user;
};

// Yearbook Access Control Middleware
const checkYearbookAccess = async (req: any, res: any, next: any) => {
  try {
    const { schoolId, year } = req.params;
    const yearNumber = parseInt(year);
    const [yearbook] = await db.select().from(yearbooks).where(and(
      eq(yearbooks.schoolId, schoolId),
      eq(yearbooks.year, yearNumber),
      eq(yearbooks.isPublished, true),
    )).limit(1);

    if (await canAccessYearbook(req.user, schoolId, yearNumber, yearbook)) {
      req.hasAccess = true;
      return next();
    }

    return res.status(403).json({ message: "You do not have access to this publication" });
  } catch (error) {
    console.error("Error checking publication access:", error);
    return res.status(500).json({ message: "Error checking access" });
  }
};

// Configure multer for file uploads
const storage_multer = multer.diskStorage({
  destination: (req, file, cb) => {
    // Different destinations based on field name
    if (file.fieldname === 'accreditationDocument') {
      cb(null, 'public/uploads/accreditation');
    } else if (file.fieldname === 'memoryFile') {
      cb(null, 'public/uploads/memories');
    } else if (file.fieldname === 'galleryImage') {
      cb(null, 'public/uploads/memories'); // Use memories directory for gallery images
    } else if (file.fieldname === 'schoolLogo') {
      cb(null, 'public/uploads/logos');
    } else if (file.fieldname === 'profileImage') {
      cb(null, 'public/uploads/profiles');
    } else {
      cb(null, 'public/uploads/yearbooks');
    }
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    if (file.fieldname === 'accreditationDocument') {
      cb(null, `accreditation-${uniqueSuffix}${path.extname(file.originalname)}`);
    } else if (file.fieldname === 'memoryFile') {
      cb(null, `memory-${uniqueSuffix}${path.extname(file.originalname)}`);
    } else if (file.fieldname === 'galleryImage') {
      cb(null, `gallery-${uniqueSuffix}${path.extname(file.originalname)}`);
    } else if (file.fieldname === 'schoolLogo') {
      cb(null, `logo-${uniqueSuffix}${path.extname(file.originalname)}`);
    } else if (file.fieldname === 'profileImage') {
      cb(null, `profile-${uniqueSuffix}${path.extname(file.originalname)}`);
    } else {
      cb(null, `yearbook-page-${uniqueSuffix}${path.extname(file.originalname)}`);
    }
  }
});

const upload = multer({ 
  storage: storage_multer,
  limits: {
    fileSize: 100 * 1024 * 1024 // 100MB limit for images and PDFs
  },
  fileFilter: (req, file, cb) => {
    // For school logos, only allow images
    if (file.fieldname === 'schoolLogo') {
      if (file.mimetype.startsWith('image/')) {
        cb(null, true);
      } else {
        cb(new Error('School logo must be an image file'));
      }
    } else if (file.mimetype.startsWith('image/') || 
        file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only image and PDF files are allowed'));
    }
  }
});


// Legacy local-file delivery must never expose an unwatermarked purchaser original.
// This keeps older saved image routes aligned with the newer protected page endpoint.
async function sendWatermarkedYearbookPage(res: any, filePath: string, user: any, yearbook: any) {
  const source = await fs.readFile(filePath);
  const normalized = await sharp(source)
    .rotate()
    .resize({ width: 1600, withoutEnlargement: true })
    .jpeg({ quality: 82 })
    .toBuffer();
  const metadata = await sharp(normalized).metadata();
  const width = Math.max(1, metadata.width || 1600);
  const height = Math.max(1, metadata.height || 2200);
  const traceCode = crypto
    .createHash("sha256")
    .update(`${user.id}:${yearbook.id}`)
    .digest("hex")
    .slice(0, 10)
    .toUpperCase();
  const watermarkSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><pattern id="wm" width="520" height="360" patternUnits="userSpaceOnUse" patternTransform="rotate(-28)"><text x="0" y="90" fill="#ffffff" fill-opacity="0.22" font-family="Arial,sans-serif" font-size="25" font-weight="700" letter-spacing="2">YEARBUK • ACCESS ${traceCode}</text></pattern></defs><rect width="100%" height="100%" fill="url(#wm)"/></svg>`
  );
  const delivered = await sharp(normalized)
    .composite([{ input: watermarkSvg }])
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
  res.setHeader("Cache-Control", "private, no-store, max-age=0, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.setHeader("Vary", "Authorization, Cookie");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", "inline; filename=\"yearbuk-page.jpg\"");
  return res.type("image/jpeg").send(delivered);
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Testing-phase sitemap: expose only Yearbuk's public homepage.
  // School profiles and yearbooks stay out until their owners are ready for launch.
  app.get("/sitemap.xml", (_req, res) => {
    const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://www.yearbuk.com/</loc></url>\n</urlset>\n`;
    res.status(200).type("application/xml; charset=utf-8").send(sitemap);
  });

  // Deleted viewer tombstones cannot use stale bearer IDs after account removal.
  app.use("/api", async (req, res, next) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith("Bearer ")) return next();

      const user = await storage.getUserById(authHeader.substring(7));
      if (user?.userType === "deleted" || user?.role === "deleted") {
        return res.status(401).json({ message: "This account has been deleted" });
      }
      next();
    } catch (error) {
      console.error("Error checking account status:", error);
      return res.status(401).json({ message: "Invalid authentication" });
    }
  });
  // Ensure upload directories exist
  await ensureUploadDirs();
  
  // Get pricing configuration from environment variables
  app.get("/api/config/prices", (req, res) => {
    res.json({
      schoolYearPrice: parseFloat(process.env.SCHOOL_YEAR_PRICE || '16.99'),
      viewerYearPrice: parseFloat(process.env.VIEWER_YEAR_PRICE || '6.99'),
    });
  });
  
  // URGENT FIX: Simple working function for pending memories
  async function getSimplePendingMemories(schoolId: string) {
    const pkg = await import('pg');
    const { Pool } = pkg.default;
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    
    // Add error handler to prevent crashes
    pool.on('error', (err) => {
      console.error('Unexpected database pool error:', err);
    });
    
    try {
      const result = await pool.query(
        'SELECT id, title, description, image_url, cloudinary_public_id, media_type, event_date, year, category, status, uploaded_by, created_at FROM memories WHERE school_id = $1 AND status = $2 ORDER BY created_at DESC',
        [schoolId, 'pending']
      );
      
      await pool.end();
      return result.rows;
    } catch (error) {
      await pool.end();
      throw error;
    }
  }
  
  // EMERGENCY BYPASS: Working test endpoint to prove data can be served
  app.get("/api/test-pending-memories/:schoolId", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const result = await getSimplePendingMemories(schoolId);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: "Database error", details: error.message });
    }
  });
  
  // DEBUG: Test authentication step by step
  app.get("/api/debug-auth/:schoolId", async (req, res) => {
    console.log("=== DEBUG AUTH START ===");
    try {
      const { schoolId } = req.params;
      console.log("SchoolId:", schoolId);
      
      const authHeader = req.headers.authorization;
      console.log("Auth header:", authHeader);
      
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        console.log("AUTH FAIL: No Bearer token");
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      console.log("User ID:", userId);
      
      const user = await storage.getUser(userId);
      console.log("User found:", user);
      
      if (!user) {
        console.log("AUTH FAIL: User not found");
        return res.status(403).json({ message: "User not found" });
      }
      
      console.log("User type:", user.userType);
      console.log("AUTH SUCCESS!");
      res.json({ success: true, userId, userType: user.userType });
    } catch (error) {
      console.error("DEBUG AUTH ERROR:", error);
      res.status(500).json({ error: "PDF_PROCESSING_FAILED" });
    }
  });
  // Static uploads serving removed for security - all images now go through secure endpoints
  // Authentication routes
  app.post("/api/auth/login", async (req, res) => {
    try {
      const { username, password, redirectContext } = req.body || {};
      if (typeof username !== "string" || typeof password !== "string" || !username.trim() || !password) {
        return res.status(400).json({ message: "Username and password are required" });
      }
      const normalizedUsername = username.trim().toLowerCase();
      
      // Try to find user by username first, then by email
      let user = await storage.getUserByUsername(normalizedUsername);
      if (!user) {
        // Check if the input looks like an email and try to find by email
        if (normalizedUsername.includes('@')) {
          user = await storage.getUserByEmail(normalizedUsername);
        }
      }
      
      // If no user account exists, check if this is a pending school registration
      if (!user) {
        const school = await storage.getSchoolByUsername(normalizedUsername);
        
        if (school && school.tempAdminCredentials) {
          // Verify password against temporary credentials
          const tempCreds = school.tempAdminCredentials as any;
          const isPasswordValid = await comparePassword(password, tempCreds.password);
          
          if (!isPasswordValid) {
            return res.status(401).json({ message: "Invalid credentials" });
          }
          
          // Password is correct, now check verification status
          
          // Check if school email is verified
          if (!school.isEmailVerified) {
            return res.status(403).json({ 
              message: `A verification link was sent to ${school.email}. Please check your inbox to continue.`,
              emailNotVerified: true,
              email: school.email,
              schoolId: school.id,
              redirectTo: `/email-verification?email=${encodeURIComponent(school.email)}&schoolId=${encodeURIComponent(school.id)}`
            });
          }
          
          // Check approval status
          if (school.approvalStatus !== 'approved') {
            return res.status(403).json({ 
              message: "Your account is under review by our moderators. You will receive a response in 3-5 business days.",
              pendingApproval: true,
              approvalStatus: school.approvalStatus,
              redirectTo: "/pending-approval?schoolId=" + encodeURIComponent(school.id) + "&username=" + encodeURIComponent(school.username)
            });
          }
          
          // If we reach here, school is verified AND approved but user account hasn't been created yet
          // This shouldn't happen in normal flow, but handle it gracefully
          return res.status(500).json({ 
            message: "Account setup incomplete. Please contact support." 
          });
        }
        
        // No user and no school registration found
        return res.status(401).json({ message: "Invalid credentials" });
      }
      
      if (user.userType === "deleted" || user.role === "deleted") {
        return res.status(401).json({ message: "This account is no longer available" });
      }

      // Compare password using the account's stored password hash.
      const isPasswordValid = await comparePassword(password, user.password);
      if (!isPasswordValid) {
        await trackLoginActivity(req, user.id, 'failed', 'Invalid password');
        return res.status(401).json({ message: "Invalid credentials" });
      }
      
      // Every regular User account must verify its email before signing in.
      // School registration retains its separate school-email approval flow.
      if (isRegularUserAccount(user) && !user.isEmailVerified) {
        await trackLoginActivity(req, user.id, 'failed', 'Email not verified');
        return res.status(403).json({ 
          message: "Please verify your email before logging in.",
          emailNotVerified: true,
          email: user.email,
          userId: user.id,
          redirectTo: "/email-verification"
        });
      }
      
      // For school accounts, validate email verification and approval status
      if (user.userType === "school" && user.schoolId) {
        const school = await storage.getSchoolById(user.schoolId);
        if (!school) {
          await trackLoginActivity(req, user.id, 'failed', 'School not found');
          return res.status(401).json({ message: "School not found" });
        }
        
        // Check if school email is verified
        if (!school.isEmailVerified) {
          await trackLoginActivity(req, user.id, 'failed', 'School email not verified');
          return res.status(403).json({ 
            message: "Please verify your school email before logging in.",
            emailNotVerified: true,
            email: school.email,
            userId: user.id,
            redirectTo: "/email-verification"
          });
        }
        
        // Check approval status
        if (school.approvalStatus !== 'approved') {
          await trackLoginActivity(req, user.id, 'failed', 'School pending approval');
          return res.status(403).json({ 
            message: "Your account has been verified but is awaiting approval by our moderation team.",
            pendingApproval: true,
            approvalStatus: school.approvalStatus,
            redirectTo: "/pending-approval"
          });
        }
      }

      // Require email 2FA for super admins in the existing protected environments,
      // or for any account that has enabled the setting.
      const isSuperAdmin = user.userType === "super_admin" || user.role === "super_admin";
      const shouldRequireTwoFactor =
        (isSuperAdmin && (process.env.NODE_ENV === "production" || Boolean(process.env.RESEND_API_KEY))) ||
        user.twoFactorEnabled === true;

      if (shouldRequireTwoFactor) {
        if (!user.email) {
          await trackLoginActivity(req, user.id, 'failed', '2FA email unavailable');
          return res.status(400).json({ message: "A valid email address is required to use two-factor authentication." });
        }

        // Check if there's already a valid, unused 2FA code
        const now = new Date();
        const hasValidCode = user.twoFactorCode && 
                            user.twoFactorCodeExpiresAt && 
                            now < user.twoFactorCodeExpiresAt;
        
        // Only generate and send a new code if:
        // A) No existing code, OR
        // B) Existing code has expired
        if (!hasValidCode) {
          // Generate 6-digit code
          const code = Math.floor(100000 + Math.random() * 900000).toString();
          const hashedCode = await hashPassword(code);
          
          // Set expiry (5 minutes from now)
          const expiresAt = new Date();
          expiresAt.setMinutes(expiresAt.getMinutes() + 5);
          
          // Update user with 2FA code
          await db.update(users)
            .set({
              twoFactorCode: hashedCode,
              twoFactorCodeExpiresAt: expiresAt,
              twoFactorCodeSentAt: new Date(),
              twoFactorCodePurpose: "login"
            })
            .where(eq(users.id, user.id));
          
          // Send 2FA code via email
          const { createTwoFactorAuthEmail } = await import("./utils/emailTemplates.js");
          const emailHtml = createTwoFactorAuthEmail(code);
          
          const emailResult = await sendEmail(
            user.email,
            "Your Security Code - Yearbuk",
            emailHtml
          );
          
          if (!emailResult.success) {
            console.error("Failed to send 2FA email:", emailResult.error);
            return res.status(500).json({ message: "Failed to send verification code" });
          }
          
          // Track login attempt (not fully successful yet)
          await trackLoginActivity(req, user.id, 'pending_2fa', 'Awaiting 2FA verification');
        } else {
          // Valid code already exists, just track the attempt
          await trackLoginActivity(req, user.id, 'pending_2fa', 'Existing 2FA code still valid');
        }
        
        // Return response indicating 2FA required (whether new code was sent or existing code is valid)
        return res.json({ 
          requires2FA: true, 
          userId: user.id,
          email: user.email,
          redirectTo: isSuperAdmin ? "/super-admin" : "/"
        });
      }

      // Track successful login for non-super-admin users
      await trackLoginActivity(req, user.id, 'success');

      // Determine redirect based on user type and redirect context
      let redirectTo = "/";
      
      if (redirectContext?.intent === 'request-alumni-status' && redirectContext?.schoolId) {
        // Alumni request now handled via dialog in the app; redirect to home
        redirectTo = "/";
      }

      // Return user info (excluding password and 2FA secrets) with redirect
      const { password: _, twoFactorCode: __, twoFactorCodeExpiresAt: ___, twoFactorCodeSentAt: ____, twoFactorCodePurpose: _____, ...userInfo } = user;
      res.json({ user: userInfo, authToken: issueAuthToken(user), redirectTo });
    } catch (error) {
      console.error("Login failed:", error);
      res.status(500).json({ message: "Login failed" });
    }
  });

  // Verify 2FA code for any account with login 2FA enabled
  app.post("/api/auth/verify-2fa", async (req, res) => {
    try {
      const { userId, code } = req.body;
      
      if (!userId || !code) {
        return res.status(400).json({ message: "User ID and code are required" });
      }
      
      // Get user
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // Super admins use the existing protected flow; other accounts must have enabled 2FA.
      const isSuperAdmin = user.userType === "super_admin" || user.role === "super_admin";
      if (!isSuperAdmin && user.twoFactorEnabled !== true) {
        return res.status(403).json({ message: "2FA not required for this account" });
      }
      
      // Login verification codes cannot be used to change account settings.
      if (user.twoFactorCodePurpose && user.twoFactorCodePurpose !== "login") {
        return res.status(400).json({ message: "No login verification code found. Please request a new one." });
      }

      // Check if code exists and hasn't expired
      if (!user.twoFactorCode || !user.twoFactorCodeExpiresAt) {
        return res.status(400).json({ message: "No verification code found. Please request a new one." });
      }
      
      const now = new Date();
      if (now > user.twoFactorCodeExpiresAt) {
        return res.status(400).json({ message: "Verification code has expired. Please request a new one." });
      }
      
      // Verify code
      const isCodeValid = await comparePassword(code.trim(), user.twoFactorCode);
      if (!isCodeValid) {
        // Track failed 2FA attempt
        await trackLoginActivity(req, user.id, 'failed', '2FA code invalid', null);
        return res.status(401).json({ message: "Invalid verification code" });
      }
      
      // Clear 2FA code after successful verification
      await db.update(users)
        .set({
          twoFactorCode: null,
          twoFactorCodeExpiresAt: null,
          twoFactorCodeSentAt: null,
          twoFactorCodePurpose: null
        })
        .where(eq(users.id, user.id));
      
      // Track successful login
      await trackLoginActivity(req, user.id, 'success', '2FA verified', null);
      
      // Return user info without password or 2FA secrets
      const { password: _, twoFactorCode: __, twoFactorCodeExpiresAt: ___, twoFactorCodeSentAt: ____, twoFactorCodePurpose: _____, ...userInfo } = user;
      res.json({ 
        user: userInfo, 
        authToken: issueAuthToken(user),
        redirectTo: isSuperAdmin ? "/super-admin" : "/" 
      });
    } catch (error) {
      console.error("2FA verification error:", error);
      res.status(500).json({ message: "Verification failed" });
    }
  });

  // Resend 2FA code for any account with login 2FA enabled
  app.post("/api/auth/resend-2fa", async (req, res) => {
    try {
      const { userId } = req.body;
      
      if (!userId) {
        return res.status(400).json({ message: "User ID is required" });
      }
      
      // Get user
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // Super admins use the existing protected flow; other accounts must have enabled 2FA.
      const isSuperAdmin = user.userType === "super_admin" || user.role === "super_admin";
      if (!isSuperAdmin && user.twoFactorEnabled !== true) {
        return res.status(403).json({ message: "2FA not required for this account" });
      }
      
      // Check cooldown (50 seconds)
      if (user.twoFactorCodeSentAt) {
        const now = new Date();
        const timeSinceLastSend = (now.getTime() - user.twoFactorCodeSentAt.getTime()) / 1000;
        if (timeSinceLastSend < 50) {
          const remainingTime = Math.ceil(50 - timeSinceLastSend);
          return res.status(429).json({ 
            message: `Please wait ${remainingTime} seconds before requesting a new code.`,
            remainingTime 
          });
        }
      }
      
      // Generate new 6-digit code
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      const hashedCode = await hashPassword(code);
      
      // Set expiry (5 minutes from now)
      const expiresAt = new Date();
      expiresAt.setMinutes(expiresAt.getMinutes() + 5);
      
      // Update user with new 2FA code
      await db.update(users)
        .set({
          twoFactorCode: hashedCode,
          twoFactorCodeExpiresAt: expiresAt,
          twoFactorCodeSentAt: new Date(),
          twoFactorCodePurpose: "login"
        })
        .where(eq(users.id, user.id));
      
      // Send 2FA code via email
      const { createTwoFactorAuthEmail } = await import("./utils/emailTemplates.js");
      const emailHtml = createTwoFactorAuthEmail(code);
      
      const emailResult = await sendEmail(
        user.email!,
        "Your Security Code - Yearbuk",
        emailHtml
      );
      
      if (!emailResult.success) {
        console.error("Failed to send 2FA email:", emailResult.error);
        return res.status(500).json({ message: "Failed to send verification code" });
      }
      
      res.json({ message: "New verification code sent successfully" });
    } catch (error) {
      console.error("2FA resend error:", error);
      res.status(500).json({ message: "Failed to resend code" });
    }
  });

  // Request a verification code before changing the 2FA setting.
  app.post("/api/auth/request-2fa-toggle", requireAuth, async (req: any, res) => {
    try {
      const { enabled } = req.body;
      if (typeof enabled !== "boolean") {
        return res.status(400).json({ message: "Two-factor authentication setting must be a boolean" });
      }

      const user = req.user;
      if (!user.email) {
        return res.status(400).json({ message: "A valid email address is required to change two-factor authentication." });
      }

      if (user.twoFactorCodeSentAt) {
        const secondsSinceLastSend = (Date.now() - new Date(user.twoFactorCodeSentAt).getTime()) / 1000;
        if (secondsSinceLastSend < 50) {
          return res.status(429).json({ message: "Please wait before requesting another verification code." });
        }
      }

      const code = crypto.randomInt(100000, 1000000).toString();
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
      const purpose = enabled ? "settings_enable" : "settings_disable";
      const hashedCode = await hashPassword(code);

      await db.update(users).set({
        twoFactorCode: hashedCode,
        twoFactorCodeExpiresAt: expiresAt,
        twoFactorCodeSentAt: new Date(),
        twoFactorCodePurpose: purpose
      }).where(eq(users.id, user.id));

      const { createTwoFactorSettingChangeEmail } = await import("./utils/emailTemplates.js");
      const emailResult = await sendEmail(
        user.email,
        enabled ? "Confirm Two-Factor Authentication" : "Confirm Two-Factor Authentication Change",
        createTwoFactorSettingChangeEmail(code, enabled)
      );

      if (!emailResult.success) {
        await db.update(users).set({
          twoFactorCode: null,
          twoFactorCodeExpiresAt: null,
          twoFactorCodeSentAt: null,
          twoFactorCodePurpose: null
        }).where(eq(users.id, user.id));
        return res.status(500).json({ message: "Failed to send verification code" });
      }

      res.json({ message: "Verification code sent", email: user.email });
    } catch (error) {
      console.error("2FA settings code request error:", error);
      res.status(500).json({ message: "Failed to request verification code" });
    }
  });

  // Verify the code and apply the exact requested 2FA setting change.
  app.post("/api/auth/verify-2fa-toggle", requireAuth, async (req: any, res) => {
    try {
      const { enabled, code } = req.body;
      if (typeof enabled !== "boolean" || typeof code !== "string" || !/^\d{6}$/.test(code.trim())) {
        return res.status(400).json({ message: "A valid 6-digit verification code is required" });
      }

      const user = req.user;
      const expectedPurpose = enabled ? "settings_enable" : "settings_disable";
      if (user.twoFactorCodePurpose !== expectedPurpose || !user.twoFactorCode || !user.twoFactorCodeExpiresAt) {
        return res.status(400).json({ message: "No matching verification code found. Please request a new one." });
      }
      if (new Date() > new Date(user.twoFactorCodeExpiresAt)) {
        return res.status(400).json({ message: "Verification code has expired. Please request a new one." });
      }

      const isCodeValid = await comparePassword(code.trim(), user.twoFactorCode);
      if (!isCodeValid) {
        return res.status(401).json({ message: "Invalid verification code" });
      }

      const [updatedUser] = await db.update(users).set({
        twoFactorEnabled: enabled,
        authVersion: sql`${users.authVersion} + 1`,
        twoFactorCode: null,
        twoFactorCodeExpiresAt: null,
        twoFactorCodeSentAt: null,
        twoFactorCodePurpose: null
      }).where(eq(users.id, user.id)).returning();
      if (!updatedUser) return res.status(404).json({ message: "User not found" });

      const { password: _, twoFactorCode: __, twoFactorCodeExpiresAt: ___, twoFactorCodeSentAt: ____, twoFactorCodePurpose: _____, ...safeUser } = updatedUser;
      res.json({
        message: "Two-factor authentication updated. All sessions have been signed out.",
        loggedOut: true,
        user: safeUser,
      });
    } catch (error) {
      console.error("2FA settings verification error:", error);
      res.status(500).json({ message: "Failed to update two-factor authentication" });
    }
  });

  // Password verification endpoint
  app.post("/api/auth/verify-password", async (req, res) => {
    try {
      const { username, password, userId } = req.body;
      
      console.log("🔐 Password verification request:", { 
        hasUsername: !!username, 
        hasPassword: !!password,
        hasUserId: !!userId,
        hasSession: !!req.session,
        sessionUserId: req.session?.userId 
      });
      
      // Priority 1: Use userId from request body
      if (userId) {
        const currentUser = await storage.getUserWithPassword(userId);
        if (!currentUser) {
          console.log("❌ User not found for user ID:", userId);
          return res.status(401).json({ message: "User not found" });
        }
        
        console.log("✓ Found user via userId, comparing password");
        const isValid = await comparePassword(password, currentUser.password);
        if (isValid) {
          console.log("✅ Password correct");
          return res.json({ verified: true });
        } else {
          console.log("❌ Password incorrect");
          return res.status(401).json({ message: "Incorrect password" });
        }
      }
      
      // Priority 2: Use session if available
      if (!username && req.session?.userId) {
        const currentUser = await storage.getUserWithPassword(req.session.userId);
        if (!currentUser) {
          console.log("❌ User not found for session ID:", req.session.userId);
          return res.status(401).json({ message: "User not found" });
        }
        
        console.log("✓ Found user via session, comparing password");
        const isValid = await comparePassword(password, currentUser.password);
        if (isValid) {
          console.log("✅ Password correct");
          return res.json({ verified: true });
        } else {
          console.log("❌ Password incorrect");
          return res.status(401).json({ message: "Incorrect password" });
        }
      }
      
      console.log("⚠️ Using legacy username/password validation");
      // Legacy behavior: verify with username and password
      const user = await storage.validateUser(username, password);
      
      if (user) {
        res.json({ verified: true });
      } else {
        res.status(401).json({ message: "Incorrect credentials" });
      }
    } catch (error) {
      console.error("Password verification error:", error);
      res.status(500).json({ message: "Verification failed" });
    }
  });

  // Request password reset
  app.post("/api/auth/request-password-reset", async (req, res) => {
    try {
      const { email } = req.body;
      
      if (!email || !email.trim()) {
        return res.status(400).json({ message: "Email is required" });
      }
      
      // Find user by email
      const user = await storage.getUserByEmail(email.toLowerCase());
      
      // For security, always return success even if user doesn't exist
      // This prevents email enumeration attacks
      if (!user) {
        return res.json({ message: "If an account exists with this email, you will receive a password reset link." });
      }
      
      // Generate secure random token
      const resetToken = crypto.randomBytes(32).toString("hex");
      const hashedToken = await hashPassword(resetToken);
      
      // Token expires in 30 minutes
      const expiresAt = new Date();
      expiresAt.setMinutes(expiresAt.getMinutes() + 30);
      
      // Save token to database
      await storage.createPasswordResetToken({
        userId: user.id,
        token: hashedToken,
        expiresAt
      });
      
      const resetLink = `${getAppBaseUrl(req)}/reset-password/${resetToken}`;
      
      // Send password reset email with liquid glass template
      const emailHtml = createPasswordResetEmail(resetLink);
      
      const emailResult = await sendEmail(
        user.email!,
        "Reset Your Yearbuk Password",
        emailHtml
      );
      
      if (!emailResult.success) {
        console.error("Failed to send password reset email:", emailResult.error);
        return res.status(500).json({ message: "Failed to send password reset email" });
      }
      
      res.json({ message: "If an account exists with this email, you will receive a password reset link." });
    } catch (error) {
      console.error("Password reset request error:", error);
      res.status(500).json({ message: "Failed to process password reset request" });
    }
  });

  // Reset password with token
  app.post("/api/auth/reset-password", async (req, res) => {
    try {
      const { token, newPassword } = req.body;
      
      if (!token || !newPassword) {
        return res.status(400).json({ message: "Token and new password are required" });
      }
      
      // Get all password reset tokens from database
      const allTokenRecords = await db.select()
        .from(passwordResetTokens);
      
      // Find matching token by comparing with bcrypt
      let matchedToken = null;
      for (const tokenRecord of allTokenRecords) {
        const isValid = await comparePassword(token, tokenRecord.token);
        if (isValid) {
          matchedToken = tokenRecord;
          break;
        }
      }
      
      if (!matchedToken) {
        return res.status(400).json({ message: "Invalid or expired reset token" });
      }
      
      // Check if token is expired
      if (new Date() > new Date(matchedToken.expiresAt)) {
        await storage.deletePasswordResetToken(matchedToken.id);
        return res.status(400).json({ message: "Invalid or expired reset token" });
      }
      
      // Hash new password
      const hashedPassword = await hashPassword(newPassword);
      
      // Update user password
      await storage.updateUser(matchedToken.userId, { password: hashedPassword });
      
      // Delete used token
      await storage.deletePasswordResetToken(matchedToken.id);
      
      // Get user for confirmation email
      const user = await storage.getUser(matchedToken.userId);
      
      // Send confirmation email with liquid glass template
      if (user && user.email) {
        const confirmationHtml = createPasswordChangedEmail();
        
        await sendEmail(
          user.email,
          "Your Yearbuk Password Was Changed",
          confirmationHtml
        );
      }
      
      res.json({ message: "Password reset successful" });
    } catch (error) {
      console.error("Password reset error:", error);
      res.status(500).json({ message: "Failed to reset password" });
    }
  });

  // Resolve a user's active organization management memberships to legacy school contexts
  // so the existing dashboard can operate while its data tables are migrated.
  app.get("/api/me/organization-dashboard-context", requireAuth, async (req: any, res) => {
    try {
      const contexts = await db.select({
        organizationId: organizations.id,
        organizationName: organizations.name,
        organizationType: organizations.organizationType,
        role: organizationMemberships.role,
        schoolId: schools.id,
        schoolName: schools.name,
      })
        .from(organizationMemberships)
        .innerJoin(organizations, eq(organizationMemberships.organizationId, organizations.id))
        .innerJoin(schools, eq(schools.organizationId, organizations.id))
        .where(and(
          eq(organizationMemberships.userId, req.user.id),
          eq(organizationMemberships.status, "active"),
          eq(organizations.approvalStatus, "approved")
        ));

      const manageable = contexts.filter((item: any) =>
        ["owner", "admin", "yearbook_manager"].includes(item.role)
      );
      res.json({ contexts: manageable });
    } catch (error) {
      console.error("Error resolving organization dashboard context:", error);
      res.status(500).json({ message: "Could not load organization dashboard access" });
    }
  });

  // Canonical memberships let one User participate in multiple organizations.
  app.get("/api/me/organizations", requireAuth, async (req: any, res) => {
    try {
      const memberships = await db.select({
        membershipId: organizationMemberships.id,
        organizationId: organizations.id,
        slug: organizations.slug,
        name: organizations.name,
        organizationType: organizations.organizationType,
        approvalStatus: organizations.approvalStatus,
        role: organizationMemberships.role,
        membershipStatus: organizationMemberships.status,
        verificationStatus: organizationMemberships.verificationStatus,
        joinedAt: organizationMemberships.joinedAt,
      })
      .from(organizationMemberships)
      .innerJoin(organizations, eq(organizationMemberships.organizationId, organizations.id))
      .where(eq(organizationMemberships.userId, req.user.id));

      res.json({ organizations: memberships });
    } catch (error) {
      console.error("Error fetching user organization memberships:", error);
      res.status(500).json({ message: "Could not load your organizations" });
    }
  });

  // Users can request membership without creating a second account.
  app.post("/api/organizations/:organizationId/membership-request", requireAuth, async (req: any, res) => {
    try {
      const { organizationId } = req.params;
      const [organization] = await db.select().from(organizations)
        .where(eq(organizations.id, organizationId)).limit(1);

      if (!organization || organization.approvalStatus !== "approved" || await isOrganizationDeleted(organizationId)) {
        return res.status(404).json({ message: "Approved organization not found" });
      }

      const existingMemberships = await db.select().from(organizationMemberships)
        .where(eq(organizationMemberships.userId, req.user.id));

      if (existingMemberships.some((membership: any) => membership.organizationId === organizationId)) {
        return res.status(409).json({ message: "You already have a membership record for this organization" });
      }

      const [createdMembership] = await db.insert(organizationMemberships).values({
        organizationId,
        userId: req.user.id,
        role: "member",
        status: "pending",
        verificationStatus: "unverified",
      }).onConflictDoNothing().returning();

      if (!createdMembership) {
        return res.status(409).json({ message: "You already have a membership record for this organization" });
      }

      res.status(201).json({ message: "Membership request submitted for organization review" });
    } catch (error) {
      console.error("Error requesting organization membership:", error);
      res.status(500).json({ message: "Could not submit membership request" });
    }
  });

  // Organization owners/admins review membership requests; global User identity is unchanged.
  app.get("/api/organizations/:organizationId/membership-requests", requireAuth, async (req: any, res) => {
    try {
      const { organizationId } = req.params;
      const memberships = await db.select().from(organizationMemberships)
        .where(eq(organizationMemberships.userId, req.user.id));
      const canManage = memberships.some((membership: any) =>
        membership.organizationId === organizationId &&
        membership.status === "active" &&
        ["owner", "admin"].includes(membership.role)
      );
      if (!canManage) return res.status(403).json({ message: "Organization administrator access required" });

      const requests = await db.select({
        membershipId: organizationMemberships.id,
        userId: users.id,
        username: users.username,
        fullName: users.fullName,
        profileImage: users.profileImage,
        email: users.email,
        role: organizationMemberships.role,
        status: organizationMemberships.status,
        verificationStatus: organizationMemberships.verificationStatus,
        requestedAt: organizationMemberships.createdAt,
      })
      .from(organizationMemberships)
      .innerJoin(users, eq(organizationMemberships.userId, users.id))
      .where(eq(organizationMemberships.organizationId, organizationId));

      res.json({ requests: requests.filter((request: any) => request.status === "pending") });
    } catch (error) {
      console.error("Error loading organization membership requests:", error);
      res.status(500).json({ message: "Could not load membership requests" });
    }
  });

  app.patch("/api/organizations/:organizationId/memberships/:membershipId", requireAuth, async (req: any, res) => {
    try {
      const { organizationId, membershipId } = req.params;
      const nextStatus = req.body?.status;
      const requestedRole = req.body?.role ?? "member";
      if (!["active", "rejected"].includes(nextStatus)) {
        return res.status(400).json({ message: "Membership status must be active or rejected" });
      }
      if (!["member", "admin", "yearbook_manager"].includes(requestedRole)) {
        return res.status(400).json({ message: "Unsupported organization membership role" });
      }

      const callerMemberships = await db.select().from(organizationMemberships)
        .where(eq(organizationMemberships.userId, req.user.id));
      const callerMembership = callerMemberships.find((membership: any) =>
        membership.organizationId === organizationId &&
        membership.status === "active" &&
        ["owner", "admin"].includes(membership.role)
      );
      if (!callerMembership) return res.status(403).json({ message: "Organization administrator access required" });
      if (requestedRole !== "member" && callerMembership.role !== "owner") {
        return res.status(403).json({ message: "Only organization owners can appoint administrators" });
      }

      const [targetMembership] = await db.select().from(organizationMemberships)
        .where(eq(organizationMemberships.id, membershipId)).limit(1);
      if (!targetMembership || targetMembership.organizationId !== organizationId) {
        return res.status(404).json({ message: "Membership request not found" });
      }
      if (targetMembership.status !== "pending" || targetMembership.role !== "member") {
        return res.status(409).json({ message: "Only pending member requests can be reviewed" });
      }

      const [updatedMembership] = await db.update(organizationMemberships)
        .set({
          status: nextStatus,
          role: nextStatus === "active" ? requestedRole : "member",
          joinedAt: nextStatus === "active" ? new Date() : null,
        })
        .where(eq(organizationMemberships.id, membershipId))
        .returning();

      res.json({ membership: updatedMembership });
    } catch (error) {
      console.error("Error reviewing organization membership:", error);
      res.status(500).json({ message: "Could not update membership" });
    }
  });



  // Existing school accounts are themselves the organization. Lazily create the
  // canonical organization row for legacy school records that predate that link.
  app.get("/api/me/school-affiliation-context", requireAuth, async (req: any, res) => {
    try {
      if (req.user.userType !== "school" || !req.user.schoolId) {
        return res.status(404).json({ message: "School account not found" });
      }
      const school = await storage.getSchoolById(req.user.schoolId);
      if (!school || !(await hasSchoolManagementAccess(req.user, school.id))) {
        return res.status(403).json({ message: "School administrator access required" });
      }

      let organizationId = school.organizationId;
      if (!organizationId) {
        const baseSlug = String(school.username || school.name || "school")
          .toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "school";
        const [organization] = await db.insert(organizations).values({
          slug: `${baseSlug}-${crypto.randomBytes(4).toString("hex")}`,
          organizationType: school.organizationType || "secondary_school",
          name: school.name,
          email: school.email,
          phoneNumber: school.phoneNumber || null,
          country: school.country,
          state: school.state || null,
          city: school.city,
          address: school.address || null,
          website: school.website || null,
          yearFounded: school.yearFounded || null,
          registrationNumber: school.registrationNumber || null,
          logo: school.logo || null,
          approvalStatus: school.approvalStatus || "pending",
          approvedBy: school.approvedBy || null,
          approvedAt: school.approvedAt || null,
          createdBy: req.user.id,
        }).returning({ id: organizations.id });
        organizationId = organization.id;
        await db.update(schools).set({ organizationId }).where(eq(schools.id, school.id));
      }

      await db.insert(organizationMemberships).values({
        organizationId,
        userId: req.user.id,
        role: "owner",
        status: "active",
        verificationStatus: "verified",
        joinedAt: new Date(),
      }).onConflictDoNothing();

      res.json({ organizationId, schoolId: school.id, schoolName: school.name });
    } catch (error) {
      console.error("Error resolving school affiliation context:", error);
      res.status(500).json({ message: "Could not load school affiliation workspace" });
    }
  });

  // Two-way student/alumni affiliation flow. These records never change User account type.
  const isOrganizationDeleted = async (organizationId: string) => {
    const [linkedSchool] = await db.select({ deletedAt: schools.deletedAt }).from(schools)
      .where(eq(schools.organizationId, organizationId)).limit(1);
    return Boolean(linkedSchool?.deletedAt);
  };

  const getOrganizationManager = async (organizationId: string, userId: string) => {
    if (await isOrganizationDeleted(organizationId)) return false;

    const memberships = await db.select().from(organizationMemberships)
      .where(eq(organizationMemberships.userId, userId));
    const organizationManager = memberships.some((membership: any) =>
      membership.organizationId === organizationId &&
      membership.status === "active" &&
      ["owner", "admin", "yearbook_manager"].includes(membership.role)
    );
    if (organizationManager) return true;
    // Legacy school administrators are still valid managers while school
    // administration is being migrated to organization memberships.
    const [school] = await db.select({ id: schools.id }).from(schools)
      .where(eq(schools.organizationId, organizationId)).limit(1);
    const managerUser = await storage.getUserById(userId);
    return school && managerUser ? hasSchoolManagementAccess(managerUser, school.id) : false;
  };

  // Search only active members affiliated with the organization linked to this school.
  app.get("/api/schools/:schoolId/member-users/search", requireAuth, async (req: any, res) => {
    try {
      const q = String(req.query.q || "").trim();
      if (q.length < 2) return res.json([]);
      const [school] = await db.select({ organizationId: schools.organizationId })
        .from(schools)
        .where(eq(schools.id, req.params.schoolId))
        .limit(1);
      if (!school?.organizationId) return res.status(404).json({ message: "Organization not found." });
      if (!(await getOrganizationManager(school.organizationId, req.user.id))) {
        return res.status(403).json({ message: "You do not have permission to search this organization's members." });
      }
      const matches = await db.select({
        id: users.id,
        username: users.username,
        fullName: users.fullName,
        profileImage: users.profileImage,
        userType: users.userType,
      })
        .from(organizationAffiliations)
        .innerJoin(users, eq(organizationAffiliations.userId, users.id))
        .where(and(
          eq(organizationAffiliations.organizationId, school.organizationId),
          eq(organizationAffiliations.status, "active"),
          or(ilike(users.fullName, `%${q}%`), ilike(users.username, `%${q}%`)),
        ))
        .limit(12);
      res.json(matches.filter((user) => user.userType !== "school"));
    } catch (error) {
      console.error("Error searching organization members for yearbook builder:", error);
      res.status(500).json({ message: "Could not search this organization's members." });
    }
  });

  app.post("/api/organizations/:organizationId/affiliation-requests", requireAuth, async (req: any, res) => {
    try {
      const { organizationId } = req.params;
      const { relationshipType, admissionYear, graduationYear,
        expectedGraduationYear, didNotGraduate = false, currentClass, customDetails = {}, schoolId } = req.body || {};
      if (!["student", "alumni"].includes(relationshipType)) {
        return res.status(400).json({ message: "Choose Student or Alumni" });
      }
      if (!Number.isInteger(admissionYear) || admissionYear < 1900 || admissionYear > 2200) {
        return res.status(400).json({ message: "A valid year of admission is required" });
      }
      if (relationshipType === "student" &&
          (!Number.isInteger(expectedGraduationYear) || expectedGraduationYear < admissionYear)) {
        return res.status(400).json({ message: "A valid expected graduation year is required for students" });
      }
      if (relationshipType === "student") {
        const [sameSchoolStudent] = await db.select().from(organizationAffiliations).where(and(
          eq(organizationAffiliations.organizationId, organizationId),
          eq(organizationAffiliations.userId, req.user.id),
          eq(organizationAffiliations.relationshipType, "student"),
          eq(organizationAffiliations.status, "active")
        )).limit(1);
        if (sameSchoolStudent) return res.status(409).json({ message: "You are already an active student at this school." });
      }
      if (relationshipType === "alumni" && !didNotGraduate &&
          (!Number.isInteger(graduationYear) || graduationYear < admissionYear)) {
        return res.status(400).json({ message: "A valid graduation year is required for alumni" });
      }
      let [organization] = await db.select().from(organizations)
        .where(eq(organizations.id, organizationId)).limit(1);
      let [school] = await db.select().from(schools)
        .where(eq(schools.organizationId, organizationId)).limit(1);
      if (!school && typeof schoolId === "string") {
        [school] = await db.select().from(schools).where(eq(schools.id, schoolId)).limit(1);
      }

      // Repair a missing/stale organization link for an already-approved school.
      // The public school profile supplies schoolId so this can be done safely.
      if (!organization && school?.approvalStatus === "approved") {
        const baseSlug = String(school.username || school.name || "school")
          .toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "school";
        await db.insert(organizations).values({
          id: organizationId,
          slug: `${baseSlug}-${crypto.randomBytes(4).toString("hex")}`,
          organizationType: school.organizationType || "secondary_school",
          name: school.name,
          email: school.email,
          phoneNumber: school.phoneNumber || null,
          country: school.country,
          state: school.state || null,
          city: school.city,
          address: school.address || null,
          website: school.website || null,
          yearFounded: school.yearFounded || null,
          registrationNumber: school.registrationNumber || null,
          logo: school.logo || null,
          approvalStatus: "approved",
          approvedBy: school.approvedBy || null,
          approvedAt: school.approvedAt || new Date(),
          createdBy: req.user.id,
        });
        await db.update(schools).set({ organizationId }).where(eq(schools.id, school.id));
        [organization] = await db.select().from(organizations)
          .where(eq(organizations.id, organizationId)).limit(1);
      }

      // A school may already be approved in the legacy schools table while its
      // linked organization row is still pending. The school approval is the
      // source of truth for this compatibility link; keep both records aligned.
      if (school?.approvalStatus === "approved" && organization && organization.approvalStatus !== "approved") {
        await db.update(organizations).set({
          approvalStatus: "approved",
          approvedBy: school.approvedBy || null,
          approvedAt: school.approvedAt || new Date(),
        }).where(eq(organizations.id, organizationId));
        [organization] = await db.select().from(organizations)
          .where(eq(organizations.id, organizationId)).limit(1);
      }

      if (!organization || organization.approvalStatus !== "approved" || await isOrganizationDeleted(organizationId)) {
        return res.status(404).json({ message: "Approved organization not found. The school or its linked organization may still be awaiting approval." });
      }
      const [existingPending] = await db.select().from(organizationAffiliationRequests)
        .where(and(eq(organizationAffiliationRequests.organizationId, organizationId),
          eq(organizationAffiliationRequests.userId, req.user.id),
          eq(organizationAffiliationRequests.relationshipType, relationshipType),
          eq(organizationAffiliationRequests.status, "pending"),
          eq(organizationAffiliationRequests.initiatedBy, "user"))).limit(1);
      if (existingPending) {
        return res.status(409).json({ message: "You already have a pending request for this school relationship" });
      }
      const [request] = await db.insert(organizationAffiliationRequests).values({
        organizationId, userId: req.user.id, relationshipType, initiatedBy: "user",
admissionYear,
        graduationYear: relationshipType === "alumni" && !didNotGraduate ? graduationYear : null,
        expectedGraduationYear: relationshipType === "student" ? expectedGraduationYear : null,
        didNotGraduate: relationshipType === "alumni" ? !!didNotGraduate : false,
        currentClass: relationshipType === "student" ? (currentClass || null) : null,
        customDetails: customDetails && typeof customDetails === "object" ? customDetails : {},
      }).returning();
      const managers = await db.select({ userId: organizationMemberships.userId })
        .from(organizationMemberships)
        .where(and(eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.status, "active")));
      for (const manager of managers) {
        const membership = await db.select().from(organizationMemberships)
          .where(and(eq(organizationMemberships.organizationId, organizationId),
            eq(organizationMemberships.userId, manager.userId))).limit(1);
        if (membership[0] && ["owner", "admin"].includes(membership[0].role)) {
          await storage.createNotification({
            userId: manager.userId, type: "affiliation_request_received",
            title: "New affiliation request",
            message: `${req.user.fullName || "A user"} requested to join ${organization.name} as ${relationshipType === "student" ? "member" : relationshipType}.`,
            isRead: false, relatedId: request.id,
          });
        }
      }
      // Preserve notifications for legacy school administrators who have not
      // yet received an organization membership during the migration.
      if (school) {
        const legacyAdmin = await storage.getSchoolAdminUser(school.id);
        const alreadyNotified = managers.some((manager: any) => manager.userId === legacyAdmin?.id);
        if (legacyAdmin?.id && !alreadyNotified) {
          await storage.createNotification({
            userId: legacyAdmin.id, type: "affiliation_request_received",
            title: "New affiliation request",
            message: `${req.user.fullName || "A user"} requested to join ${organization.name} as ${relationshipType === "student" ? "member" : relationshipType}.`,
            isRead: false, relatedId: request.id,
          });
        }
      }
      res.status(201).json({ request });
    } catch (error) {
      console.error("Error creating affiliation request:", error);
      if (isUniqueConstraintViolation(error)) {
        return res.status(409).json({ message: "A request or invitation for this relationship is already open." });
      }
      res.status(500).json({ message: "Could not submit affiliation request" });
    }
  });

  app.get("/api/organizations/:organizationId/affiliation-requests", requireAuth, async (req: any, res) => {
    try {
      const { organizationId } = req.params;
      if (!(await getOrganizationManager(organizationId, req.user.id))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }
      const requests = await db.select({
        request: organizationAffiliationRequests,
        user: { id: users.id, username: users.username, fullName: users.fullName,
          email: users.email, profileImage: users.profileImage },
      }).from(organizationAffiliationRequests)
        .innerJoin(users, eq(organizationAffiliationRequests.userId, users.id))
        .where(eq(organizationAffiliationRequests.organizationId, organizationId));
      res.json({ requests });
    } catch (error) {
      console.error("Error fetching affiliation requests:", error);
      res.status(500).json({ message: "Could not load affiliation requests" });
    }
  });

  app.post("/api/organizations/:organizationId/affiliations", requireAuth, async (req: any, res) => {
    try {
      const { organizationId } = req.params;
      if (!(await getOrganizationManager(organizationId, req.user.id))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }
      const { userId, relationshipType, admissionYear, graduationYear,
        expectedGraduationYear, didNotGraduate = false, currentClass, customDetails = {} } = req.body || {};
      if (!userId || !["student", "alumni"].includes(relationshipType)) {
        return res.status(400).json({ message: "A user and Student or Alumni relationship are required" });
      }
      if (admissionYear != null && (!Number.isInteger(admissionYear) || admissionYear < 1900 || admissionYear > 2200)) {
        return res.status(400).json({ message: "Admission year must be a valid year" });
      }
      if (relationshipType === "student" && expectedGraduationYear != null &&
          (!Number.isInteger(expectedGraduationYear) || (admissionYear != null && expectedGraduationYear < admissionYear))) {
        return res.status(400).json({ message: "Expected graduation year is invalid" });
      }
      if (relationshipType === "alumni" && graduationYear != null &&
          (!Number.isInteger(graduationYear) || (admissionYear != null && graduationYear < admissionYear))) {
        return res.status(400).json({ message: "Graduation year is invalid" });
      }
      const [targetUser] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
      if (!targetUser) return res.status(404).json({ message: "User not found" });
      const [school] = await db.select().from(schools).where(eq(schools.organizationId, organizationId)).limit(1);
      const affiliation = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`);
        const [existing] = await tx.select().from(organizationAffiliations).where(and(
          eq(organizationAffiliations.organizationId, organizationId),
          eq(organizationAffiliations.userId, userId),
          eq(organizationAffiliations.relationshipType, relationshipType),
          eq(organizationAffiliations.status, "active")
        )).limit(1);
        if (existing) throw new Error("This person already has this active school affiliation");
        if (relationshipType === "student") {
          const [otherStudent] = await tx.select().from(organizationAffiliations).where(and(
            eq(organizationAffiliations.userId, userId),
            eq(organizationAffiliations.relationshipType, "student"),
            eq(organizationAffiliations.status, "active")
          )).limit(1);
          if (otherStudent) throw new Error("This person is already an active student at another school. They must apply to the new school and receive approval before their current school record can move to Alumni.");
        }
        const [created] = await tx.insert(organizationAffiliations).values({
          organizationId, userId, relationshipType,
          admissionYear: admissionYear ?? null,
          graduationYear: relationshipType === "alumni" && !didNotGraduate ? (graduationYear ?? null) : null,
          expectedGraduationYear: relationshipType === "student" ? (expectedGraduationYear ?? null) : null,
          didNotGraduate: relationshipType === "alumni" ? !!didNotGraduate : false,
          currentClass: currentClass || null,
          customDetails: customDetails && typeof customDetails === "object" && !Array.isArray(customDetails) ? customDetails : {},
          status: "active", verifiedBy: req.user.id, verifiedAt: new Date(),
        }).returning();
        return created;
      });
      await storage.createNotification({
        userId, type: "affiliation_added", title: "School affiliation added",
        message: `Your school affiliation as ${relationshipType} has been added by the school.`,
        isRead: false, relatedId: affiliation.id,
      });
      res.status(201).json({ affiliation });
    } catch (error) {
      console.error("Error directly adding school affiliation:", error);
      const message = error instanceof Error ? error.message : "Could not add school affiliation";
      res.status(isUniqueConstraintViolation(error) || /already has this active school affiliation|already an active student at another school/i.test(message) ? 409 : 500).json({ message });
    }
  });

  app.get("/api/organizations/:organizationId/affiliations", requireAuth, async (req: any, res) => {
    try {
      const { organizationId } = req.params;
      if (!(await getOrganizationManager(organizationId, req.user.id))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }
      const affiliations = await db.select({
        affiliation: organizationAffiliations,
        user: { id: users.id, username: users.username, fullName: users.fullName,
          email: users.email, profileImage: users.profileImage },
      }).from(organizationAffiliations)
        .innerJoin(users, eq(organizationAffiliations.userId, users.id))
        .where(eq(organizationAffiliations.organizationId, organizationId));
      res.json({ affiliations });
    } catch (error) {
      console.error("Error fetching organization affiliations:", error);
      res.status(500).json({ message: "Could not load organization affiliations" });
    }
  });

  app.post("/api/organizations/:organizationId/affiliation-invitations", requireAuth, async (req: any, res) => {
    try {
      const { organizationId } = req.params;
      if (!(await getOrganizationManager(organizationId, req.user.id))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }
      const { userId, relationshipType, admissionYear, graduationYear,
        expectedGraduationYear, didNotGraduate = false, currentClass, customDetails = {} } = req.body || {};
      if (!userId || !["student", "alumni"].includes(relationshipType)) {
        return res.status(400).json({ message: "A user and Student or Alumni relationship are required" });
      }
      if (admissionYear != null && (!Number.isInteger(admissionYear) || admissionYear < 1900 || admissionYear > 2200)) {
        return res.status(400).json({ message: "Admission year must be a valid year" });
      }
      if (relationshipType === "student" && expectedGraduationYear != null &&
          (!Number.isInteger(expectedGraduationYear) || (admissionYear != null && expectedGraduationYear < admissionYear))) {
        return res.status(400).json({ message: "Expected graduation year is invalid" });
      }
      if (relationshipType === "alumni" && graduationYear != null &&
          (!Number.isInteger(graduationYear) || (admissionYear != null && graduationYear < admissionYear))) {
        return res.status(400).json({ message: "Graduation year is invalid" });
      }
      const [targetUser] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
      if (!targetUser) return res.status(404).json({ message: "User not found" });
      const [invitation] = await db.insert(organizationAffiliationRequests).values({
        organizationId, userId, relationshipType, initiatedBy: "organization",
        admissionYear: admissionYear ?? null,
        graduationYear: relationshipType === "alumni" && !didNotGraduate ? (graduationYear ?? null) : null,
        expectedGraduationYear: relationshipType === "student" ? (expectedGraduationYear ?? null) : null,
        didNotGraduate: relationshipType === "alumni" ? !!didNotGraduate : false,
        currentClass: currentClass || null,
        customDetails: customDetails && typeof customDetails === "object" ? customDetails : {},
      }).returning();
      await storage.createNotification({
        userId, type: "affiliation_invitation",
        title: "Organization invitation",
        message: `${req.user.fullName || "An organization administrator"} invited you to join an organization as ${relationshipType}.`,
        isRead: false, relatedId: invitation.id,
      });
      res.status(201).json({ invitation });
    } catch (error) {
      console.error("Error creating affiliation invitation:", error);
      if (isUniqueConstraintViolation(error)) {
        return res.status(409).json({ message: "An open request or invitation already exists for this relationship." });
      }
      res.status(500).json({ message: "Could not send affiliation invitation" });
    }
  });

  app.patch("/api/organizations/:organizationId/affiliation-requests/:requestId", requireAuth, async (req: any, res) => {
    try {
      const { organizationId, requestId } = req.params;
      const { status, reviewNotes } = req.body || {};
      if (!["approved", "rejected"].includes(status)) {
        return res.status(400).json({ message: "Choose approved or rejected" });
      }
      if (!(await getOrganizationManager(organizationId, req.user.id))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }
      const [request] = await db.select().from(organizationAffiliationRequests)
        .where(and(eq(organizationAffiliationRequests.id, requestId),
          eq(organizationAffiliationRequests.organizationId, organizationId))).limit(1);
      const isUserApplication = request?.initiatedBy === "user" && request.status === "pending";
      const isAcceptedInvitation = request?.initiatedBy === "organization" && request.status === "awaiting_school_approval";
      if (!request || (!isUserApplication && !isAcceptedInvitation)) {
        return res.status(404).json({ message: "No affiliation request or accepted invitation is awaiting school review" });
      }
      const result = await db.transaction(async (tx) => {
        // Serialize approvals for this account so two schools cannot both become
        // the user's active Student school at the same time.
        await tx.execute(sql`SELECT id FROM users WHERE id = ${request.userId} FOR UPDATE`);
        const [next] = await tx.update(organizationAffiliationRequests).set({
          status, reviewedBy: req.user.id, reviewedAt: new Date(), reviewNotes: reviewNotes || null,
        }).where(and(eq(organizationAffiliationRequests.id, requestId),
          eq(organizationAffiliationRequests.status, request.status))).returning();
        if (!next) throw new Error("Affiliation request is no longer pending");
        const previousStudentAffiliations: any[] = [];
        if (status === "approved") {
          if (request.relationshipType === "student") {
            const activeStudents = await tx.select().from(organizationAffiliations).where(and(
              eq(organizationAffiliations.userId, request.userId),
              eq(organizationAffiliations.relationshipType, "student"),
              eq(organizationAffiliations.status, "active")
            ));
            const alreadyAtThisSchool = activeStudents.some((item: any) => item.organizationId === organizationId);
            if (alreadyAtThisSchool) throw new Error("This user is already an active student at this school");
            for (const previous of activeStudents) {
              const [moved] = await tx.update(organizationAffiliations).set({
                relationshipType: "alumni",
                graduationYear: null,
                expectedGraduationYear: null,
              }).where(and(eq(organizationAffiliations.id, previous.id),
                eq(organizationAffiliations.status, "active"))).returning();
              if (moved) previousStudentAffiliations.push(moved);
            }
          }
          await tx.insert(organizationAffiliations).values({
            organizationId, userId: request.userId, relationshipType: request.relationshipType,
            admissionYear: request.admissionYear,
            graduationYear: request.graduationYear, expectedGraduationYear: request.expectedGraduationYear,
            didNotGraduate: request.didNotGraduate, currentClass: request.currentClass,
            customDetails: request.customDetails, status: "active",
            verifiedBy: req.user.id, verifiedAt: new Date(), sourceRequestId: request.id,
          });
        }
        return { request: next, previousStudentAffiliations };
      });
      const updated = result.request;
      await storage.createNotification({
        userId: request.userId, type: status === "approved" ? "affiliation_approved" : "affiliation_rejected",
        title: status === "approved" ? "Affiliation approved" : "Affiliation request rejected",
        message: status === "approved" ? "Your organization affiliation has been approved." :
          `Your organization affiliation request was rejected.${reviewNotes ? " " + reviewNotes : ""}`,
        isRead: false, relatedId: request.id,
      });
      // Notify every previous school after the new school has approved the student.
      for (const previous of result.previousStudentAffiliations) {
        const [previousOrganization] = await db.select().from(organizations)
          .where(eq(organizations.id, previous.organizationId)).limit(1);
        await storage.createNotification({
          userId: request.userId, type: "affiliation_moved_to_alumni",
          title: "Your previous school record moved to Alumni",
          message: `Your Student record at ${previousOrganization?.name || "your previous school"} has automatically moved to Alumni because your new school approved your application.`,
          isRead: false, relatedId: previous.id,
        });
        const managers = await db.select().from(organizationMemberships)
          .where(and(eq(organizationMemberships.organizationId, previous.organizationId),
            eq(organizationMemberships.status, "active")));
        const recipientIds = new Set<string>(managers
          .filter((item: any) => ["owner", "admin"].includes(item.role))
          .map((item: any) => item.userId));
        const [previousSchool] = await db.select().from(schools)
          .where(eq(schools.organizationId, previous.organizationId)).limit(1);
        if (previousSchool) {
          const legacyAdmin = await storage.getSchoolAdminUser(previousSchool.id);
          if (legacyAdmin?.id) recipientIds.add(legacyAdmin.id);
        }
        for (const recipientId of recipientIds) {
          await storage.createNotification({
            userId: recipientId, type: "student_moved_to_alumni",
            title: "Former member joined another school",
            message: `A member has been approved by another school. Their affiliation with ${previousOrganization?.name || "your school"} has automatically moved to Alumni.`,
            isRead: false, relatedId: previous.id,
          });
        }
      }
      res.json({ request: updated });
    } catch (error) {
      console.error("Error reviewing affiliation request:", error);
      const message = error instanceof Error ? error.message : "Could not review affiliation request";
      res.status(isUniqueConstraintViolation(error) || /already an active student|no longer pending/i.test(message) ? 409 : 500).json({ message });
    }
  });

  app.get("/api/me/affiliation-invitations", requireAuth, async (req: any, res) => {
    try {
      const invitations = await db.select({
        invitation: organizationAffiliationRequests,
        organization: {
          id: organizations.id,
          name: organizations.name,
          slug: organizations.slug,
          logo: sql<string | null>`coalesce(${organizations.logo}, ${schools.logo})`,
        },
      }).from(organizationAffiliationRequests)
        .innerJoin(organizations, eq(organizationAffiliationRequests.organizationId, organizations.id))
        .leftJoin(schools, eq(schools.organizationId, organizations.id))
        .where(and(eq(organizationAffiliationRequests.userId, req.user.id),
          eq(organizationAffiliationRequests.initiatedBy, "organization"),
          sql`${organizationAffiliationRequests.status} in ('pending', 'awaiting_school_approval')`));
      res.json({ invitations });
    } catch (error) {
      console.error("Error fetching affiliation invitations:", error);
      res.status(500).json({ message: "Could not load affiliation invitations" });
    }
  });

  app.patch("/api/me/affiliation-invitations/:requestId", requireAuth, async (req: any, res) => {
    try {
      const { requestId } = req.params;
      const { status } = req.body || {};
      if (!["approved", "rejected"].includes(status)) {
        return res.status(400).json({ message: "Choose approved or rejected" });
      }
      const [invitation] = await db.select().from(organizationAffiliationRequests)
        .where(and(eq(organizationAffiliationRequests.id, requestId),
          eq(organizationAffiliationRequests.userId, req.user.id),
          eq(organizationAffiliationRequests.initiatedBy, "organization"),
          eq(organizationAffiliationRequests.status, "pending"))).limit(1);
      if (!invitation) return res.status(404).json({ message: "Pending invitation not found" });

      // An organization has already approved this proposed affiliation by sending
      // the invitation. The user's acceptance is the only remaining consent step.
      // Do not send accepted organization invitations back for a second review.
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM users WHERE id = ${req.user.id} FOR UPDATE`);
        const [updated] = await tx.update(organizationAffiliationRequests)
          .set({ status: status === "approved" ? "approved" : "rejected", reviewedAt: new Date() })
          .where(and(eq(organizationAffiliationRequests.id, requestId),
            eq(organizationAffiliationRequests.status, "pending"))).returning();
        if (!updated) throw new Error("Invitation is no longer awaiting your response");

        const movedStudentAffiliations: any[] = [];
        if (status === "approved") {
          if (invitation.relationshipType === "student") {
            const activeStudents = await tx.select().from(organizationAffiliations).where(and(
              eq(organizationAffiliations.userId, req.user.id),
              eq(organizationAffiliations.relationshipType, "student"),
              eq(organizationAffiliations.status, "active")
            ));
            if (activeStudents.some((item: any) => item.organizationId === invitation.organizationId)) {
              throw new Error("You already have an active student affiliation with this organization");
            }
            for (const previous of activeStudents) {
              const [moved] = await tx.update(organizationAffiliations).set({
                relationshipType: "alumni",
                graduationYear: null,
                expectedGraduationYear: null,
              }).where(and(eq(organizationAffiliations.id, previous.id),
                eq(organizationAffiliations.status, "active"))).returning();
              if (moved) movedStudentAffiliations.push(moved);
            }
          }
          await tx.insert(organizationAffiliations).values({
            organizationId: invitation.organizationId,
            userId: req.user.id,
            relationshipType: invitation.relationshipType,
            admissionYear: invitation.admissionYear,
            graduationYear: invitation.graduationYear,
            expectedGraduationYear: invitation.expectedGraduationYear,
            didNotGraduate: invitation.didNotGraduate,
            currentClass: invitation.currentClass,
            customDetails: invitation.customDetails,
            status: "active",
            verifiedBy: req.user.id,
            verifiedAt: new Date(),
            sourceRequestId: invitation.id,
          });
        }
        return { invitation: updated, movedStudentAffiliations };
      });

      const [organization] = await db.select().from(organizations)
        .where(eq(organizations.id, invitation.organizationId)).limit(1);
      const relationshipLabel = invitation.relationshipType === "student" ? "member" : "alumni";
      const managers = await db.select().from(organizationMemberships)
        .where(and(eq(organizationMemberships.organizationId, invitation.organizationId),
          eq(organizationMemberships.status, "active")));
      for (const manager of managers.filter((item: any) => ["owner", "admin", "yearbook_manager"].includes(item.role))) {
        await storage.createNotification({
          userId: manager.userId, type: "affiliation_invitation_response",
          title: status === "approved" ? "Organization invitation accepted" : "Organization invitation declined",
          message: status === "approved"
            ? `${req.user.fullName || "A user"} accepted your invitation and is now a ${relationshipLabel}.`
            : `${req.user.fullName || "A user"} declined your invitation to join ${organization?.name || "your organization"} as ${relationshipLabel}.`,
          isRead: false, relatedId: invitation.id,
        });
      }
      await storage.createNotification({
        userId: req.user.id,
        type: status === "approved" ? "affiliation_approved" : "affiliation_rejected",
        title: status === "approved" ? "Organization invitation accepted" : "Organization invitation declined",
        message: status === "approved"
          ? `You are now a ${relationshipLabel} of ${organization?.name || "the organization"}.`
          : `You declined the invitation to join ${organization?.name || "the organization"}.`,
        isRead: false, relatedId: invitation.id,
      });
      res.json({ invitation: result.invitation, movedStudentAffiliations: result.movedStudentAffiliations });
    } catch (error) {
      console.error("Error responding to affiliation invitation:", error);
      const message = error instanceof Error ? error.message : "Could not respond to invitation";
      res.status(isUniqueConstraintViolation(error) || /already have an active student affiliation|no longer awaiting/i.test(message) ? 409 : 500).json({ message });
    }
  });

  app.get("/api/me/affiliation-requests", requireAuth, async (req: any, res) => {
    try {
      const requests = await db.select({
        request: organizationAffiliationRequests,
        organization: { id: organizations.id, name: organizations.name, slug: organizations.slug },
      }).from(organizationAffiliationRequests)
        .innerJoin(organizations, eq(organizationAffiliationRequests.organizationId, organizations.id))
        .where(and(eq(organizationAffiliationRequests.userId, req.user.id),
          eq(organizationAffiliationRequests.initiatedBy, "user")));
      res.json({ requests });
    } catch (error) {
      console.error("Error fetching user's affiliation requests:", error);
      res.status(500).json({ message: "Could not load affiliation requests" });
    }
  });

  app.get("/api/me/affiliations", requireAuth, async (req: any, res) => {
    try {
      const affiliations = await db.select({
        affiliation: organizationAffiliations,
        organization: { id: organizations.id, name: organizations.name, slug: organizations.slug },
      }).from(organizationAffiliations)
        .innerJoin(organizations, eq(organizationAffiliations.organizationId, organizations.id))
        .where(eq(organizationAffiliations.userId, req.user.id));
      res.json({ affiliations });
    } catch (error) {
      console.error("Error fetching user affiliations:", error);
      res.status(500).json({ message: "Could not load affiliations" });
    }
  });

  app.delete("/api/me/affiliations/:affiliationId", requireAuth, async (req: any, res) => {
    try {
      const [removed] = await db.update(organizationAffiliations).set({
        status: "removed",
        graduationYear: new Date().getFullYear(),
      })
        .where(and(eq(organizationAffiliations.id, req.params.affiliationId),
          eq(organizationAffiliations.userId, req.user.id),
          eq(organizationAffiliations.status, "active"))).returning();
      if (!removed) return res.status(404).json({ message: "Active affiliation not found" });
      res.json({ affiliation: removed });
    } catch (error) {
      console.error("Error leaving school affiliation:", error);
      res.status(500).json({ message: "Could not leave school affiliation" });
    }
  });

  app.delete("/api/organizations/:organizationId/affiliations/:affiliationId", requireAuth, async (req: any, res) => {
    try {
      const { organizationId, affiliationId } = req.params;
      if (!(await getOrganizationManager(organizationId, req.user.id))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }
      const [current] = await db.select().from(organizationAffiliations)
        .where(and(eq(organizationAffiliations.id, affiliationId),
          eq(organizationAffiliations.organizationId, organizationId),
          eq(organizationAffiliations.status, "active"))).limit(1);
      if (!current) return res.status(404).json({ message: "Active affiliation not found" });
      const retainAsAlumni = req.body?.retainAsAlumni === true;
      const [removed] = await db.update(organizationAffiliations).set(
        current.relationshipType === "student" && retainAsAlumni
          ? { relationshipType: "alumni", graduationYear: null, expectedGraduationYear: null }
          : {
              status: "removed",
              graduationYear: current.relationshipType === "student"
                ? new Date().getFullYear()
                : current.graduationYear,
            }
      ).where(and(eq(organizationAffiliations.id, affiliationId),
        eq(organizationAffiliations.organizationId, organizationId),
        eq(organizationAffiliations.status, "active"))).returning();
      if (!removed) return res.status(409).json({ message: "Affiliation has already changed" });
      await storage.createNotification({
        userId: removed.userId,
        type: current.relationshipType === "student" && retainAsAlumni ? "affiliation_moved_to_alumni" : "affiliation_removed",
        title: current.relationshipType === "student" && retainAsAlumni ? "School record updated" : "School affiliation removed",
        message: current.relationshipType === "student" && retainAsAlumni
          ? "Your school has moved your Student record to its Alumni records."
          : "Your school has removed your affiliation from its records.",
        isRead: false, relatedId: removed.id,
      });
      res.json({ affiliation: removed });
    } catch (error) {
      console.error("Error removing affiliation:", error);
      res.status(500).json({ message: "Could not remove affiliation" });
    }
  });

  // A user may create an independent community group. It is never official
  // unless an approved organization creates or explicitly adopts it.
  app.post("/api/community-groups", requireAuth, async (req: any, res) => {
    try {
      const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
      const slugSource = typeof req.body?.slug === "string" && req.body.slug.trim()
        ? req.body.slug
        : name;
      const slug = slugSource.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      if (!name || name.length > 120 || !slug) {
        return res.status(400).json({ message: "A valid group name is required" });
      }
      if (!["public", "members"].includes(req.body?.visibility ?? "private")) {
        return res.status(400).json({ message: "Private groups are not available until invitations are supported" });
      }

      const parsed = insertCommunityGroupSchema.safeParse({
        organizationId: null,
        name,
        slug,
        groupType: req.body?.groupType ?? "community",
        description: typeof req.body?.description === "string" ? req.body.description.trim() : null,
        metadata: req.body?.metadata && typeof req.body.metadata === "object" && !Array.isArray(req.body.metadata)
          ? req.body.metadata
          : {},
        visibility: req.body?.visibility ?? "private",
        approvalStatus: "approved",
        isOfficial: false,
        startDate: req.body?.startDate ? new Date(req.body.startDate) : null,
        endDate: req.body?.endDate ? new Date(req.body.endDate) : null,
        createdBy: req.user.id,
      });
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid group details", errors: parsed.error.flatten() });
      }

      const [group] = await db.insert(communityGroups).values(parsed.data).returning();
      await db.insert(communityGroupMemberships).values({
        groupId: group.id,
        userId: req.user.id,
        role: "owner",
        status: "active",
        verificationStatus: "verified",
        joinedAt: new Date(),
      });
      res.status(201).json({ group });
    } catch (error: any) {
      if (error?.code === "23505") return res.status(409).json({ message: "A group with this slug already exists" });
      console.error("Error creating community group:", error);
      res.status(500).json({ message: "Could not create community group" });
    }
  });

  // Only organization owners/admins can create official organization groups.
  app.post("/api/organizations/:organizationId/community-groups", requireAuth, async (req: any, res) => {
    try {
      const { organizationId } = req.params;
      const [organization] = await db.select().from(organizations)
        .where(eq(organizations.id, organizationId)).limit(1);
      if (!organization || organization.approvalStatus !== "approved" || await isOrganizationDeleted(organizationId)) {
        return res.status(404).json({ message: "Approved organization not found" });
      }

      const [adminMembership] = await db.select().from(organizationMemberships)
        .where(and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.userId, req.user.id),
          eq(organizationMemberships.status, "active")
        )).limit(1);
      if (!adminMembership || !["owner", "admin"].includes(adminMembership.role)) {
        return res.status(403).json({ message: "Organization owner or admin access required" });
      }

      const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
      const slugSource = typeof req.body?.slug === "string" && req.body.slug.trim()
        ? req.body.slug
        : name;
      const slug = slugSource.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      if (!name || name.length > 120 || !slug) {
        return res.status(400).json({ message: "A valid group name is required" });
      }
      if (!["public", "members"].includes(req.body?.visibility ?? "private")) {
        return res.status(400).json({ message: "Private groups are not available until invitations are supported" });
      }

      const parsed = insertCommunityGroupSchema.safeParse({
        organizationId,
        name,
        slug,
        groupType: req.body?.groupType ?? "cohort",
        description: typeof req.body?.description === "string" ? req.body.description.trim() : null,
        metadata: req.body?.metadata && typeof req.body.metadata === "object" && !Array.isArray(req.body.metadata)
          ? req.body.metadata
          : {},
        visibility: req.body?.visibility ?? "members",
        approvalStatus: "approved",
        isOfficial: true,
        startDate: req.body?.startDate ? new Date(req.body.startDate) : null,
        endDate: req.body?.endDate ? new Date(req.body.endDate) : null,
        createdBy: req.user.id,
      });
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid group details", errors: parsed.error.flatten() });
      }

      const [group] = await db.insert(communityGroups).values(parsed.data).returning();
      await db.insert(communityGroupMemberships).values({
        groupId: group.id,
        userId: req.user.id,
        role: "owner",
        status: "active",
        verificationStatus: "verified",
        joinedAt: new Date(),
      });
      res.status(201).json({ group });
    } catch (error: any) {
      if (error?.code === "23505") return res.status(409).json({ message: "A group with this slug already exists" });
      console.error("Error creating official organization group:", error);
      res.status(500).json({ message: "Could not create organization group" });
    }
  });

  app.get("/api/me/community-groups", requireAuth, async (req: any, res) => {
    try {
      const memberships = await db.select({
        membershipId: communityGroupMemberships.id,
        role: communityGroupMemberships.role,
        membershipStatus: communityGroupMemberships.status,
        verificationStatus: communityGroupMemberships.verificationStatus,
        group: communityGroups,
      })
        .from(communityGroupMemberships)
        .innerJoin(communityGroups, eq(communityGroupMemberships.groupId, communityGroups.id))
        .where(eq(communityGroupMemberships.userId, req.user.id));
      res.json({ groups: memberships });
    } catch (error) {
      console.error("Error loading user's community groups:", error);
      res.status(500).json({ message: "Could not load your groups" });
    }
  });


  app.get("/api/community-groups/discover", requireAuth, async (req: any, res) => {
    try {
      const [availableGroups, existingMemberships, deletedOrganizations] = await Promise.all([
        db.select().from(communityGroups).where(eq(communityGroups.approvalStatus, "approved")),
        db.select().from(communityGroupMemberships)
          .where(eq(communityGroupMemberships.userId, req.user.id)),
        db.select({ organizationId: schools.organizationId }).from(schools)
          .where(sql`${schools.deletedAt} IS NOT NULL AND ${schools.organizationId} IS NOT NULL`),
      ]);
      const existingGroupIds = new Set(existingMemberships.map((item: any) => item.groupId));
      const deletedOrganizationIds = new Set(deletedOrganizations.map((item: any) => item.organizationId));
      const discoverable = availableGroups.filter((group: any) =>
        group.visibility !== "private" &&
        (!group.organizationId || !deletedOrganizationIds.has(group.organizationId)) &&
        !existingGroupIds.has(group.id)
      );
      res.json({ groups: discoverable });
    } catch (error) {
      console.error("Error discovering community groups:", error);
      res.status(500).json({ message: "Could not discover community groups" });
    }
  });

  app.post("/api/community-groups/:groupId/membership-request", requireAuth, async (req: any, res) => {
    try {
      const { groupId } = req.params;
      const [group] = await db.select().from(communityGroups)
        .where(eq(communityGroups.id, groupId)).limit(1);
      if (!group || group.approvalStatus !== "approved" ||
          (group.organizationId && await isOrganizationDeleted(group.organizationId))) {
        return res.status(404).json({ message: "Approved group not found" });
      }
      if (group.visibility === "private") {
        return res.status(403).json({ message: "This group is private and requires an invitation" });
      }
      if (group.isOfficial && group.organizationId) {
        const [organization] = await db.select().from(organizations)
          .where(eq(organizations.id, group.organizationId)).limit(1);
        const [organizationMembership] = await db.select().from(organizationMemberships)
          .where(and(
            eq(organizationMemberships.organizationId, group.organizationId),
            eq(organizationMemberships.userId, req.user.id),
            eq(organizationMemberships.status, "active")
          )).limit(1);
        if (organization?.approvalStatus !== "approved" || await isOrganizationDeleted(group.organizationId) || !organizationMembership) {
          return res.status(403).json({ message: "You must be an active member of an approved organization before requesting its official group" });
        }
      }

      const [membership] = await db.insert(communityGroupMemberships).values({
        groupId,
        userId: req.user.id,
        role: "member",
        status: "pending",
        verificationStatus: "unverified",
      }).onConflictDoNothing().returning();
      if (!membership) return res.status(409).json({ message: "You already have a membership record for this group" });
      res.status(201).json({ message: "Group membership request submitted", membership });
    } catch (error) {
      console.error("Error requesting group membership:", error);
      res.status(500).json({ message: "Could not submit group membership request" });
    }
  });


  app.get("/api/me/community-group-membership-requests", requireAuth, async (req: any, res) => {
    try {
      const myMemberships = await db.select().from(communityGroupMemberships)
        .where(and(
          eq(communityGroupMemberships.userId, req.user.id),
          eq(communityGroupMemberships.status, "active")
        ));
      const manageableGroupIds = new Set(myMemberships
        .filter((item: any) => ["owner", "admin"].includes(item.role))
        .map((item: any) => item.groupId));
      if (manageableGroupIds.size === 0) return res.json({ requests: [] });

      const pendingRequests = await db.select({
        membershipId: communityGroupMemberships.id,
        groupId: communityGroups.id,
        groupName: communityGroups.name,
        userId: users.id,
        username: users.username,
        fullName: users.fullName,
        profileImage: users.profileImage,
        requestedAt: communityGroupMemberships.createdAt,
      })
        .from(communityGroupMemberships)
        .innerJoin(communityGroups, eq(communityGroupMemberships.groupId, communityGroups.id))
        .innerJoin(users, eq(communityGroupMemberships.userId, users.id))
        .where(eq(communityGroupMemberships.status, "pending"));
      res.json({ requests: pendingRequests.filter((item: any) => manageableGroupIds.has(item.groupId)) });
    } catch (error) {
      console.error("Error loading group membership requests for current user:", error);
      res.status(500).json({ message: "Could not load your group membership requests" });
    }
  });

  app.get("/api/community-groups/:groupId/membership-requests", requireAuth, async (req: any, res) => {
    try {
      const { groupId } = req.params;
      const [callerMembership] = await db.select().from(communityGroupMemberships)
        .where(and(
          eq(communityGroupMemberships.groupId, groupId),
          eq(communityGroupMemberships.userId, req.user.id),
          eq(communityGroupMemberships.status, "active")
        )).limit(1);
      if (!callerMembership || !["owner", "admin"].includes(callerMembership.role)) {
        return res.status(403).json({ message: "Group owner or admin access required" });
      }

      const requests = await db.select({
        membershipId: communityGroupMemberships.id,
        userId: users.id,
        username: users.username,
        fullName: users.fullName,
        profileImage: users.profileImage,
        role: communityGroupMemberships.role,
        status: communityGroupMemberships.status,
        verificationStatus: communityGroupMemberships.verificationStatus,
        requestedAt: communityGroupMemberships.createdAt,
      })
        .from(communityGroupMemberships)
        .innerJoin(users, eq(communityGroupMemberships.userId, users.id))
        .where(eq(communityGroupMemberships.groupId, groupId));
      res.json({ requests: requests.filter((request: any) => request.status === "pending") });
    } catch (error) {
      console.error("Error loading group membership requests:", error);
      res.status(500).json({ message: "Could not load group membership requests" });
    }
  });

  app.patch("/api/community-groups/:groupId/memberships/:membershipId", requireAuth, async (req: any, res) => {
    try {
      const { groupId, membershipId } = req.params;
      const nextStatus = req.body?.status;
      const requestedRole = req.body?.role ?? "member";
      if (!["active", "rejected"].includes(nextStatus)) {
        return res.status(400).json({ message: "Membership status must be active or rejected" });
      }
      if (!["member", "moderator", "admin"].includes(requestedRole)) {
        return res.status(400).json({ message: "Unsupported group membership role" });
      }

      const [callerMembership] = await db.select().from(communityGroupMemberships)
        .where(and(
          eq(communityGroupMemberships.groupId, groupId),
          eq(communityGroupMemberships.userId, req.user.id),
          eq(communityGroupMemberships.status, "active")
        )).limit(1);
      if (!callerMembership || !["owner", "admin"].includes(callerMembership.role)) {
        return res.status(403).json({ message: "Group owner or admin access required" });
      }
      if (requestedRole !== "member" && callerMembership.role !== "owner") {
        return res.status(403).json({ message: "Only group owners can appoint admins or moderators" });
      }

      const [targetMembership] = await db.select().from(communityGroupMemberships)
        .where(eq(communityGroupMemberships.id, membershipId)).limit(1);
      if (!targetMembership || targetMembership.groupId !== groupId ||
          targetMembership.status !== "pending" || targetMembership.role !== "member") {
        return res.status(404).json({ message: "Pending group membership request not found" });
      }
      const [group] = await db.select().from(communityGroups)
        .where(eq(communityGroups.id, groupId)).limit(1);
      if (group?.organizationId && await isOrganizationDeleted(group.organizationId)) {
        return res.status(404).json({ message: "Organization group is no longer available" });
      }
      if (nextStatus === "active" && group?.isOfficial && group.organizationId) {
        const [organization] = await db.select().from(organizations)
          .where(eq(organizations.id, group.organizationId)).limit(1);
        const [organizationMembership] = await db.select().from(organizationMemberships)
          .where(and(
            eq(organizationMemberships.organizationId, group.organizationId),
            eq(organizationMemberships.userId, targetMembership.userId),
            eq(organizationMemberships.status, "active")
          )).limit(1);
        if (organization?.approvalStatus !== "approved" || await isOrganizationDeleted(group.organizationId) || !organizationMembership) {
          return res.status(403).json({ message: "Only active members of an approved organization can join an official group" });
        }
      }

      const [updatedMembership] = await db.update(communityGroupMemberships)
        .set({
          status: nextStatus,
          role: nextStatus === "active" ? requestedRole : "member",
          joinedAt: nextStatus === "active" ? new Date() : null,
          verificationStatus: nextStatus === "active"
            ? (group?.isOfficial ? "verified" : "pending")
            : "unverified",
        })
        .where(eq(communityGroupMemberships.id, membershipId))
        .returning();
      res.json({ membership: updatedMembership });
    } catch (error) {
      console.error("Error reviewing group membership:", error);
      res.status(500).json({ message: "Could not update group membership" });
    }
  });

  app.post("/api/auth/signup", async (req, res) => {
    try {
      const { username, password, firstName, middleName, lastName, dateOfBirth, email, phoneNumber } = req.body;
      
      // Require email for verification
      if (!email || !email.trim()) {
        return res.status(400).json({ message: "Email is required for account verification" });
      }
      
      // Check if username already exists
      const existingUser = await storage.getUserByUsername(username);
      if (existingUser) {
        return res.status(400).json({ message: "Username already exists" });
      }
      
      // Check if email already exists
      const existingUserWithEmail = await storage.getUserByEmail(email.toLowerCase());
      if (existingUserWithEmail) {
        return res.status(400).json({ message: "This email is already registered" });
      }
      
      // Check if phone number already exists (if provided)
      if (phoneNumber && phoneNumber.trim() !== "") {
        const existingUserWithPhone = await storage.getUserByPhoneNumber(phoneNumber);
        if (existingUserWithPhone) {
          return res.status(400).json({ message: "This phone number is already registered with another account" });
        }
      }
      
      // Hash password before storing
      const hashedPassword = await hashPassword(password);
      
      const user = await storage.createUser({
        username: username.toLowerCase(),
        password: hashedPassword,
        userType: "viewer", // Legacy classification retained for compatibility; this is a regular User identity
        role: "user",
        firstName: formatTitleCase(firstName),
        middleName: middleName ? formatTitleCase(middleName) : undefined,
        lastName: formatTitleCase(lastName),
        dateOfBirth,
        email: email.toLowerCase(),
        phoneNumber: phoneNumber || undefined,
        profileImage: undefined,
        isEmailVerified: false,
      });
      
      // Generate email verification token
      const verificationToken = crypto.randomBytes(32).toString("hex");
      
      // Set token expiry to 24 hours from now
      const tokenExpiry = new Date();
      tokenExpiry.setHours(tokenExpiry.getHours() + 24);
      
      // Update user with verification token and expiry
      await storage.updateUser(user.id, {
        emailVerificationToken: verificationToken,
        emailVerificationTokenExpiresAt: tokenExpiry,
      });
      
      const baseUrl = getAppBaseUrl(req);
      const verificationLink = `${baseUrl}/verify-email/${verificationToken}`;
      
      // Send verification email with liquid glass template
      const emailHtml = createVerificationEmail(verificationLink);
      
      console.log('🔔 About to send verification email to:', email.toLowerCase());
      const emailResult = await sendEmail(email.toLowerCase(), "Verify Your Yearbuk Account", emailHtml);
      console.log('🔔 Email send result:', emailResult);
      
      // Return user info (excluding password and token)
      const { password: _, emailVerificationToken: __, ...userInfo } = user;
      res.json({ 
        user: userInfo, 
        message: "Account created successfully. Please check your email to verify your account."
      });
    } catch (error) {
      console.error("Signup error:", error);
      res.status(500).json({ message: "Signup failed" });
    }
  });

  // Email verification endpoint
  app.get("/api/verify-email/:token", async (req, res) => {
    try {
      const { token } = req.params;
      
      // Find user by verification token
      const user = await storage.getUserByVerificationToken(token);
      
      if (!user) {
        return res.status(400).json({ 
          success: false,
          message: "Invalid or expired verification link." 
        });
      }
      
      // Check if token has expired
      if (user.emailVerificationTokenExpiresAt && new Date() > user.emailVerificationTokenExpiresAt) {
        return res.status(400).json({ 
          success: false,
          message: "Verification link has expired. Please request a new one.",
          expired: true
        });
      }
      
      // Check if already verified
      if (user.isEmailVerified) {
        return res.json({ 
          success: true,
          message: "Email already verified. You can now log in.",
          alreadyVerified: true
        });
      }
      
      // Update user - mark as verified and clear token
      await storage.updateUser(user.id, {
        isEmailVerified: true,
        emailVerificationToken: null,
        emailVerificationTokenExpiresAt: null,
      });
      
      res.json({ 
        success: true,
        message: "Email verified successfully! You can now log in." 
      });
    } catch (error) {
      console.error("Email verification error:", error);
      res.status(500).json({ 
        success: false,
        message: "Verification failed. Please try again." 
      });
    }
  });

  // School email verification endpoint
  app.get("/api/verify-school-email/:token", async (req, res) => {
    try {
      const { token } = req.params;
      
      // Find school by verification token
      const school = await storage.getSchoolByVerificationToken(token);
      
      if (!school) {
        return res.status(400).json({ 
          success: false,
          message: "Invalid or expired verification link." 
        });
      }
      
      // Check if token has expired
      if (school.emailVerificationTokenExpiresAt && new Date() > school.emailVerificationTokenExpiresAt) {
        return res.status(400).json({ 
          success: false,
          message: "Verification link has expired. Please request a new one.",
          expired: true
        });
      }
      
      // Check if already verified
      if (school.isEmailVerified) {
        return res.json({ 
          success: true,
          message: "Email already verified. Your registration is pending approval.",
          alreadyVerified: true,
          schoolId: school.id,
          username: school.username
        });
      }
      
      // Update school - mark as verified and clear token
      await storage.updateSchool(school.id, {
        isEmailVerified: true,
        emailVerificationToken: null,
        emailVerificationTokenExpiresAt: null,
      });
      
      // Notify super admin about new verified school pending approval
      const superAdmins = await storage.getSuperAdmins();
      for (const admin of superAdmins) {
        await storage.createNotification({
          userId: admin.id,
          type: 'school_pending_approval',
          title: 'New School Pending Approval',
          message: `${school.name} has verified their email and is awaiting approval.`,
          relatedId: school.id,
        });
      }
      
      res.json({ 
        success: true,
        message: "Email verified successfully! Your registration will be reviewed by our moderation team. Expect a response within 3-5 business days.",
        schoolId: school.id,
        username: school.username
      });
    } catch (error) {
      console.error("School email verification error:", error);
      res.status(500).json({ 
        success: false,
        message: "Verification failed. Please try again." 
      });
    }
  });

  // Resend verification email endpoint with cooldown
  const resendCooldowns = new Map<string, number>(); // Track last resend time by userId
  
  app.post("/api/resend-verification", async (req, res) => {
    try {
      const { userId } = req.body;
      
      if (!userId || !userId.trim()) {
        return res.status(400).json({ message: "User ID is required" });
      }
      
      // Find user by ID
      const user = await storage.getUser(userId);
      
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // Check if already verified
      if (user.isEmailVerified) {
        return res.status(400).json({ message: "This email is already verified. You can log in." });
      }
      
      // Check cooldown (50 seconds)
      const lastSentTime = resendCooldowns.get(userId);
      const now = Date.now();
      const cooldownPeriod = 50000; // 50 seconds in milliseconds
      
      if (lastSentTime && (now - lastSentTime) < cooldownPeriod) {
        const remainingTime = Math.ceil((cooldownPeriod - (now - lastSentTime)) / 1000);
        return res.status(429).json({ 
          message: `Please wait ${remainingTime} seconds before requesting another verification email.`,
          remainingTime 
        });
      }
      
      // Generate new verification token
      const verificationToken = crypto.randomBytes(32).toString("hex");
      
      // Set token expiry to 24 hours from now
      const tokenExpiry = new Date();
      tokenExpiry.setHours(tokenExpiry.getHours() + 24);
      
      // Update user with new token and expiry (invalidates old token)
      await storage.updateUser(user.id, {
        emailVerificationToken: verificationToken,
        emailVerificationTokenExpiresAt: tokenExpiry,
      });
      
      const baseUrl = getAppBaseUrl(req);
      const verificationLink = `${baseUrl}/verify-email/${verificationToken}`;
      
      // Send verification email
      const emailHtml = createVerificationEmail(verificationLink);
      
      await sendEmail(user.email!, "Verify Your Yearbuk Account", emailHtml);
      
      // Update cooldown tracker
      resendCooldowns.set(userId, now);
      
      res.json({ message: "Verification email sent. Please check your inbox." });
    } catch (error) {
      console.error("Resend verification error:", error);
      res.status(500).json({ message: "Failed to send verification email. Please try again." });
    }
  });

  // School registration route - Creates registration request only, no user account
  app.post("/api/auth/school-register", upload.single('accreditationDocument'), async (req, res) => {
    try {
      const { username, password, schoolName, organizationType = "secondary_school", country, state, city, email, phoneNumber, website, address, yearFounded, registrationNumber } = req.body;
      
      // Log phone number validation for debugging null constraint issues
      if (!phoneNumber) {
        console.error("ERROR: Phone number is missing or null in school registration:", {
          received: phoneNumber,
          type: typeof phoneNumber,
          allFields: Object.keys(req.body)
        });
      }
      
      // School level choices share one school identity. Other organization types remain supported.
      const supportedOrganizationTypes = ["primary_school", "secondary_school", "combined_school", "university", "nysc", "other"];
      if (!supportedOrganizationTypes.includes(organizationType)) {
        if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
        return res.status(400).json({ message: "Choose a supported organization type." });
      }

      // Validate required fields
      if (!username || !password || !schoolName || !country || !city || !email || !phoneNumber || !yearFounded) {
        return res.status(400).json({ message: "Missing required fields" });
      }

      // School verification evidence is required before a registration can be submitted.
      if (!registrationNumber || !registrationNumber.trim()) {
        if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
        return res.status(400).json({ message: "School approval or registration number is required" });
      }
      if (!req.file) {
        return res.status(400).json({ message: "Please upload an official school approval or registration document" });
      }
      if (req.file.size > 10 * 1024 * 1024) {
        await fs.unlink(req.file.path).catch(() => {});
        return res.status(400).json({ message: "The school verification document must be 10MB or smaller" });
      }
      if (!/\.(pdf|png|jpe?g)$/i.test(req.file.originalname)) {
        await fs.unlink(req.file.path).catch(() => {});
        return res.status(400).json({ message: "The verification document must be a PDF, PNG, JPG or JPEG file" });
      }
      
      // Check if username already exists (reserved for when account is created)
      const existingUser = await storage.getUserByUsername(username);
      if (existingUser) {
        return res.status(400).json({ message: "Username already exists" });
      }
      
      // Check if school with this email already has a request
      const existingSchool = await storage.getSchoolByEmail(email);
      if (existingSchool) {
        return res.status(400).json({ message: "A school registration with this email already exists" });
      }
      
      // Hash the temporary admin password for secure storage
      const hashedPassword = await hashPassword(password);
      
      // Store accreditation evidence in durable private Cloudinary storage.
      // Render's application filesystem is ephemeral and must not be used for permanent uploads.
      let accreditationCloudinaryId: string;
      const accreditationExtension = path.extname(req.file.originalname).toLowerCase();
      try {
        await fs.access(req.file.path);
        const uploadedDocument = await uploadSecureYearbookPage(
          req.file.path,
          "yearbuk/accreditation",
          { resource_type: accreditationExtension === ".pdf" ? "raw" : "image" }
        );
        accreditationCloudinaryId = uploadedDocument.publicId;
      } catch (uploadError) {
        console.error("School accreditation document storage failed:", uploadError);
        await fs.unlink(req.file.path).catch(() => {});
        return res.status(503).json({
          message: "We couldn't securely store your verification document. Please try again later."
        });
      } finally {
        // The temporary local upload is only needed while transferring it to Cloudinary.
        await fs.unlink(req.file.path).catch(() => {});
      }

      // Generate email verification token
      const verificationToken = crypto.randomBytes(32).toString("hex");
      
      // Set token expiry to 24 hours from now
      const tokenExpiry = new Date();
      tokenExpiry.setHours(tokenExpiry.getHours() + 24);
      
      // Create school registration request with temporary admin credentials - NO USER ACCOUNT YET
      const school = await storage.createSchool({
        username,
        name: formatTitleCase(schoolName),
        organizationType,
        address: address ? formatTitleCase(address) : undefined,
        country,
        state: state || undefined,
        city: formatTitleCase(city),
        email,
        phoneNumber: phoneNumber, // This maps to phone_number column in DB
        website: website || undefined,
        yearFounded: parseInt(yearFounded),
        registrationNumber: registrationNumber.trim(),
        // Keep the original extension for type detection; the actual file lives in Cloudinary.
        accreditationDocument: accreditationExtension,
        accreditationCloudinaryId,
        emailVerificationToken: verificationToken,
        emailVerificationTokenExpiresAt: tokenExpiry,
        isEmailVerified: false,
        tempAdminCredentials: {
          username,
          password: hashedPassword,
          firstName: formatTitleCase(schoolName),
          lastName: ""
        } as any
      });
      
       const baseUrl = getAppBaseUrl(req);
      const verificationLink = `${baseUrl}/verify-school-email/${verificationToken}`;
      
      const emailHtml = createSchoolVerificationEmail(verificationLink, schoolName);
      
      await sendEmail(email, `Verify Your Yearbuk Organization Registration`, emailHtml);
      
      res.json({ 
        school: {
          id: school.id,
          name: school.name,
          email: school.email,
          approvalStatus: school.approvalStatus
        },
        message: "Registration submitted! Please check your email to verify your organization." 
      });
    } catch (error) {
      console.error("School registration error:", error);
      res.status(500).json({ message: "School registration failed" });
    }
  });

  // Send a short-lived email code before a pending school registration can be deleted.
  app.post("/api/auth/pending-school-registration/request-deletion-code", async (req, res) => {
    try {
      const { schoolId } = req.body || {};
      if (typeof schoolId !== "string" || !schoolId.trim()) {
        return res.status(400).json({ message: "A valid school registration is required." });
      }
      const school = await storage.getSchoolById(schoolId);
      if (!school || school.approvalStatus !== "pending" || !school.isEmailVerified) {
        return res.status(404).json({ message: "This pending school registration could not be found." });
      }
      const credentials = (school.tempAdminCredentials || {}) as any;
      const now = Date.now();
      const lastSentAt = Number(credentials.deletionCodeSentAt || 0);
      if (lastSentAt && now - lastSentAt < 60_000) {
        return res.status(429).json({ message: "Please wait before requesting another code." });
      }
      const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
      const updatedCredentials = {
        ...credentials,
        deletionCodeHash: crypto.createHash("sha256").update(code).digest("hex"),
        deletionCodeExpiresAt: new Date(now + 5 * 60_000).toISOString(),
        deletionCodeSentAt: now,
        deletionCodeAttempts: 0,
      };
      await db.update(schools).set({ tempAdminCredentials: updatedCredentials }).where(eq(schools.id, school.id));
      const emailHtml = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#1f2937"><h2>Confirm Yearbuk account deletion</h2><p>Use this code to confirm the permanent deletion of your pending school registration:</p><div style="font-size:30px;font-weight:bold;letter-spacing:8px;padding:18px;background:#f3f4f6;text-align:center;border-radius:8px">${code}</div><p>This code expires in 5 minutes. If you did not request this, you can ignore this email.</p></div>`;
      const emailResult = await sendEmail(school.email, "Your Yearbuk account deletion code", emailHtml);
      if (emailResult?.error) {
        console.error("Pending school deletion code email failed:", emailResult.error);
        return res.status(500).json({ message: "We couldn't send the verification code. Please try again." });
      }
      return res.json({ message: "A 6-digit confirmation code has been sent to your registered school email." });
    } catch (error) {
      console.error("Pending school deletion code request error:", error);
      return res.status(500).json({ message: "We couldn't send the verification code. Please try again." });
    }
  });

  // A valid email code is required to permanently remove a pending school registration.
  app.delete("/api/auth/pending-school-registration", async (req, res) => {
    try {
      const { schoolId, code } = req.body || {};
      if (typeof schoolId !== "string" || !schoolId.trim() || typeof code !== "string" || !/^\d{6}$/.test(code)) {
        return res.status(400).json({ message: "Enter the 6-digit code sent to your registered email." });
      }
      const school = await storage.getSchoolById(schoolId);
      if (!school || school.approvalStatus !== "pending" || !school.isEmailVerified) {
        return res.status(404).json({ message: "This pending school registration could not be found." });
      }
      const credentials = (school.tempAdminCredentials || {}) as any;
      const expiresAt = Date.parse(credentials.deletionCodeExpiresAt || "");
      const suppliedHash = crypto.createHash("sha256").update(code).digest();
      const storedHash = typeof credentials.deletionCodeHash === "string" ? Buffer.from(credentials.deletionCodeHash, "hex") : Buffer.alloc(0);
      if (!credentials.deletionCodeHash || !Number.isFinite(expiresAt) || Date.now() > expiresAt) {
        return res.status(400).json({ message: "The verification code has expired. Request a new one." });
      }
      if (Number(credentials.deletionCodeAttempts || 0) >= 5) {
        return res.status(429).json({ message: "Too many incorrect attempts. Request a new verification code." });
      }
      if (storedHash.length !== suppliedHash.length || !crypto.timingSafeEqual(storedHash, suppliedHash)) {
        await db.update(schools).set({
          tempAdminCredentials: { ...credentials, deletionCodeAttempts: Number(credentials.deletionCodeAttempts || 0) + 1 }
        }).where(eq(schools.id, school.id));
        return res.status(401).json({ message: "The verification code is incorrect." });
      }
      const accreditationDocument = school.accreditationDocument;
      const accreditationCloudinaryId = school.accreditationCloudinaryId;
      const deleted = await storage.deleteSchool(school.id);
      if (!deleted) return res.status(500).json({ message: "We couldn't delete this registration. Please try again." });
      if (accreditationCloudinaryId) {
        await deleteFromCloudinary(accreditationCloudinaryId).catch((error) => {
          console.error("Could not remove deleted school verification document from Cloudinary:", error);
        });
      }
      if (accreditationDocument && accreditationDocument.includes("/")) {
        const root = path.resolve(process.cwd(), "public/uploads/accreditation");
        const resolved = path.resolve(process.cwd(), accreditationDocument);
        const relative = path.relative(root, resolved);
        if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) {
          await fs.unlink(resolved).catch((error) => { if (error?.code !== "ENOENT") console.error("Could not remove deleted school verification document:", error); });
        }
      }
      return res.json({ message: "Your pending school registration has been permanently deleted." });
    } catch (error) {
      console.error("Pending school registration deletion error:", error);
      return res.status(500).json({ message: "We couldn't delete this registration. Please try again." });
    }
  });

  // User routes
  // Search users by name or username (for photo tagging) - must be before /api/users/:id
  app.get("/api/users/search", async (req, res) => {
    try {
      const q = (req.query.q as string) || "";
      if (q.trim().length < 2) return res.json([]);
      const results = await storage.searchUsersByName(q);
      res.json(results.map(u => ({ id: u.id, username: u.username, fullName: u.fullName, profileImage: u.profileImage, userType: u.userType })));
    } catch (error) {
      console.error("Error searching users:", error);
      res.status(500).json({ message: "Failed to search users" });
    }
  });

  app.get("/api/search/recent", requireAuth, async (req: any, res) => {
    try {
      const searches = await storage.getRecentSearches(req.user.id);
      res.json(searches.map(search => ({
        id: search.targetId,
        kind: search.searchType,
        username: search.targetUsername,
        label: search.targetLabel,
        profileImage: search.targetImage,
      })));
    } catch (error) {
      console.error("Error fetching recent searches:", error);
      res.status(500).json({ message: "Failed to fetch recent searches" });
    }
  });

  app.post("/api/search/recent", requireAuth, async (req: any, res) => {
    try {
      const parsed = insertRecentSearchSchema.safeParse({
        userId: req.user.id,
        searchType: req.body?.kind,
        targetId: req.body?.id,
        targetUsername: req.body?.username,
        targetLabel: req.body?.label,
        targetImage: req.body?.profileImage || null,
      });
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid recent search" });
      }

      const search = await storage.saveRecentSearch(parsed.data);
      res.status(201).json({
        id: search.targetId,
        kind: search.searchType,
        username: search.targetUsername,
        label: search.targetLabel,
        profileImage: search.targetImage,
      });
    } catch (error) {
      console.error("Error saving recent search:", error);
      res.status(500).json({ message: "Failed to save recent search" });
    }
  });

  app.delete("/api/search/recent", requireAuth, async (req: any, res) => {
    try {
      await storage.clearRecentSearches(req.user.id);
      res.status(204).send();
    } catch (error) {
      console.error("Error clearing recent searches:", error);
      res.status(500).json({ message: "Failed to clear recent searches" });
    }
  });

  app.get("/api/users/:id", async (req, res) => {
    try {
      const user = await storage.getUser(req.params.id);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      const { password: _, twoFactorCode: __, twoFactorCodeExpiresAt: ___, twoFactorCodeSentAt: ____, twoFactorCodePurpose: _____, emailVerificationToken: ______, emailVerificationTokenExpiresAt: _______, ...userInfo } = user;
      res.json(userInfo);
    } catch (error) {
      res.status(500).json({ message: "Failed to get user" });
    }
  });

  // School routes
  app.get("/api/schools", async (req, res) => {
    try {
      // Only return approved schools for public access (viewer/alumni accounts)
      const schools = await storage.getApprovedSchools();
      res.json(schools.map(toPublicSchoolProfile));
    } catch (error) {
      res.status(500).json({ message: "Failed to get schools" });
    }
  });

  // Authenticated viewers can browse alumni only for schools where they have
  // an active, school-approved (verified) affiliation.
  // Only public profile fields are returned; private contact details are never exposed.
  // Authenticated members can browse the alumni or current-member directory
  // only for schools where they have an active, school-approved affiliation.
  app.get("/api/schools/:schoolId/alumni", requireAuth, async (req: any, res) => {
    try {
      const relationshipType = req.query.type === "student" ? "student" : "alumni";
      const [school] = await db.select({
        id: schools.id,
        organizationId: schools.organizationId,
        approvalStatus: schools.approvalStatus,
      }).from(schools).where(eq(schools.id, req.params.schoolId)).limit(1);
      if (!school || school.approvalStatus !== "approved") {
        return res.status(404).json({ message: "Approved school not found" });
      }
      if (!school.organizationId) return res.json({ members: [] });

      const viewerAffiliations = await db.select({
        id: organizationAffiliations.id,
        relationshipType: organizationAffiliations.relationshipType,
      })
        .from(organizationAffiliations)
        .where(and(
          eq(organizationAffiliations.userId, req.user.id),
          eq(organizationAffiliations.organizationId, school.organizationId),
          eq(organizationAffiliations.status, "active"),
        ));
      if (viewerAffiliations.length === 0) {
        return res.status(403).json({ message: "An approved affiliation with this school is required to browse its directory" });
      }
      // The Members directory is private to people who are currently approved
      // students/members of this same organization. Alumni and historical
      // affiliations never grant access, even if another affiliation is active.
      if (relationshipType === "student" && !viewerAffiliations.some((affiliation: any) => affiliation.relationshipType === "student")) {
        return res.status(403).json({ message: "Current member affiliation is required to browse the Members directory" });
      }

      const members = await db.select({
        id: users.id,
        username: users.username,
        fullName: users.fullName,
        profileImage: users.profileImage,
        admissionYear: organizationAffiliations.admissionYear,
        graduationYear: organizationAffiliations.graduationYear,
        expectedGraduationYear: organizationAffiliations.expectedGraduationYear,
        didNotGraduate: organizationAffiliations.didNotGraduate,
      }).from(organizationAffiliations)
        .innerJoin(users, eq(organizationAffiliations.userId, users.id))
        .where(and(
          eq(organizationAffiliations.organizationId, school.organizationId),
          eq(organizationAffiliations.relationshipType, relationshipType),
          eq(organizationAffiliations.status, "active"),
        ));
      res.json({ members });
    } catch (error) {
      console.error("Error fetching public school directory:", error);
      res.status(500).json({ message: "Could not load this school's directory" });
    }
  });

  app.get("/api/schools/search", async (req, res) => {
    try {
      const query = req.query.q as string;
      if (!query || query.trim() === '') {
        return res.json([]);
      }
      const schools = await storage.searchSchools(query.trim());
      res.json(schools.map(toPublicSchoolProfile));
    } catch (error) {
      console.error("Error searching schools:", error);
      res.status(500).json({ message: "Failed to search schools" });
    }
  });

  // Get public user profile by username
  app.get("/api/users/by-username/:username", async (req, res) => {
    try {
      const { username } = req.params;
      const user = await storage.getUserByUsername(username.toLowerCase());
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }
      // Return only public fields
      res.json({
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        profileImage: user.profileImage,
        userType: user.userType,
      });
    } catch (error) {
      console.error("Error fetching user by username:", error);
      res.status(500).json({ message: "Failed to get user" });
    }
  });

  // Authenticated organization search for organization workspaces.
  app.get("/api/organizations/search", requireAuth, async (req: any, res) => {
    try {
      const query = String(req.query.q || "").trim();
      if (query.length < 2) return res.json([]);
      const matches = await db.select({ id: organizations.id, slug: organizations.slug, name: organizations.name, organizationType: organizations.organizationType, logo: organizations.logo })
        .from(organizations)
        .leftJoin(schools, eq(schools.organizationId, organizations.id))
        .where(and(
          eq(organizations.approvalStatus, "approved"),
          sql`(${schools.id} IS NULL OR ${schools.deletedAt} IS NULL)`,
          or(ilike(organizations.name, `%${query}%`), ilike(organizations.slug, `%${query}%`)),
        ))
        .limit(12);
      res.json(matches);
    } catch (error) {
      console.error("Error searching organizations:", error);
      res.status(500).json({ message: "Could not search organizations" });
    }
  });

  // Organization-to-organization discovery exposes approved memory posts only.
  app.get("/api/organizations/:organizationId/memories", requireAuth, async (req: any, res) => {
    try {
      const [organizationSchool] = await db.select({ schoolId: schools.id }).from(schools)
        .innerJoin(organizations, eq(schools.organizationId, organizations.id))
        .where(and(
          eq(schools.organizationId, req.params.organizationId),
          eq(organizations.approvalStatus, "approved")
        )).limit(1);
      if (!organizationSchool) return res.status(404).json({ message: "Organization memories not found" });
      // Filter and cap the public gallery in PostgreSQL instead of loading
      // every memory for this school into the application process.
      const approvedMemories = await db.select({
        id: memories.id,
        title: memories.title,
        description: memories.description,
        imageUrl: memories.imageUrl,
        cloudinaryPublicId: memories.cloudinaryPublicId,
        eventDate: memories.eventDate,
        year: memories.year,
        category: memories.category,
      }).from(memories)
        .where(and(
          eq(memories.schoolId, organizationSchool.schoolId),
          eq(memories.status, "approved")
        ))
        .orderBy(desc(memories.createdAt))
        .limit(60);

      res.json(approvedMemories.map((memory) => ({
        id: memory.id,
        title: memory.title,
        description: memory.description,
        imageUrl: getMemoryImageUrl(memory.imageUrl, memory.cloudinaryPublicId),
        eventDate: memory.eventDate,
        year: memory.year,
        category: memory.category,
      })));
    } catch (error) {
      console.error("Error fetching organization memories:", error);
      res.status(500).json({ message: "Could not load organization memories" });
    }
  });

  // Public, read-only organization profile lookup by canonical slug.
  app.get("/api/organizations/by-slug/:slug", async (req, res) => {
    try {
      const slug = decodeURIComponent(req.params.slug).trim().toLowerCase();
      const [organization] = await db.select({
        id: organizations.id,
        slug: organizations.slug,
        organizationType: organizations.organizationType,
        name: organizations.name,
        description: organizations.description,
        website: organizations.website,
        country: organizations.country,
        state: organizations.state,
        city: organizations.city,
        address: organizations.address,
        yearFounded: organizations.yearFounded,
        logo: organizations.logo,
        coverPhoto: organizations.coverPhoto,
      }).from(organizations)
        .leftJoin(schools, eq(schools.organizationId, organizations.id))
        .where(and(
          eq(organizations.slug, slug),
          eq(organizations.approvalStatus, "approved"),
          sql`(${schools.id} IS NULL OR ${schools.deletedAt} IS NULL)`,
        ))
        .limit(1);
      if (!organization) return res.status(404).json({ message: "Approved organization not found" });
      return res.json(organization);
    } catch (error) {
      console.error("Error fetching public organization profile:", error);
      return res.status(500).json({ message: "Failed to get organization profile" });
    }
  });

  app.get("/api/schools/by-username/:username", async (req, res) => {
    try {
      const username = decodeURIComponent(req.params.username).trim().toLowerCase();
      const school = await storage.getSchoolByUsername(username);
      if (!school) {
        return res.status(404).json({ message: "School not found" });
      }
      res.json(toPublicSchoolProfile(school));
    } catch (error) {
      console.error("Error fetching school by username:", error);
      res.status(500).json({ message: "Failed to get school" });
    }
  });

  // School gallery image routes
  app.get("/api/schools/:schoolId/gallery", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const images = await storage.getSchoolGalleryImages(schoolId);
      res.json(images);
    } catch (error) {
      console.error("Error fetching school gallery images:", error);
      res.status(500).json({ message: "Failed to get gallery images" });
    }
  });

  app.post("/api/schools/:schoolId/gallery", upload.single('galleryImage'), async (req, res) => {
    try {
      const { schoolId } = req.params;
      const file = req.file;
      
      if (!file) {
        return res.status(400).json({ message: "No image uploaded" });
      }

      // Authentication check
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      
      if (!user || !(await hasSchoolManagementAccess(user, schoolId))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }

      const { title, description } = req.body;
      
      // Get next display order
      const existingImages = await storage.getSchoolGalleryImages(schoolId);
      const nextDisplayOrder = existingImages.length;

      const imageData = {
        schoolId,
        imageUrl: `/uploads/memories/${file.filename}`, // Now correctly matches upload destination
        title: title || null,
        description: description || null,
        displayOrder: nextDisplayOrder,
        isActive: true
      };

      // Validate the data
      const validatedData = insertSchoolGalleryImageSchema.parse(imageData);
      const galleryImage = await storage.addSchoolGalleryImage(validatedData);
      
      res.status(201).json({ ...galleryImage, message: "Gallery image uploaded successfully!" });
    } catch (error) {
      console.error("Error creating gallery image:", error);
      res.status(500).json({ message: "Failed to upload gallery image" });
    }
  });

  app.patch("/api/schools/:schoolId/gallery/:imageId", async (req, res) => {
    try {
      const { schoolId, imageId } = req.params;
      
      // Authentication check
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      
      if (!user || !(await hasSchoolManagementAccess(user, schoolId))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }

      // Validate updates and whitelist allowed fields to prevent schoolId tampering
      const allowedUpdates = ['title', 'description', 'displayOrder', 'isActive'];
      const updates = {};
      for (const [key, value] of Object.entries(req.body)) {
        if (allowedUpdates.includes(key)) {
          updates[key] = value;
        }
      }
      
      const updatedImage = await storage.updateSchoolGalleryImage(imageId, schoolId, updates);
      
      if (!updatedImage) {
        return res.status(404).json({ message: "Gallery image not found" });
      }
      
      res.json(updatedImage);
    } catch (error) {
      console.error("Error updating gallery image:", error);
      res.status(500).json({ message: "Failed to update gallery image" });
    }
  });

  app.delete("/api/schools/:schoolId/gallery/:imageId", async (req, res) => {
    try {
      const { schoolId, imageId } = req.params;
      
      // Authentication check
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      
      if (!user || !(await hasSchoolManagementAccess(user, schoolId))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }

      const success = await storage.deleteSchoolGalleryImage(imageId, schoolId);
      
      if (!success) {
        return res.status(404).json({ message: "Gallery image not found" });
      }
      
      res.json({ message: "Gallery image deleted successfully" });
    } catch (error) {
      console.error("Error deleting gallery image:", error);
      res.status(500).json({ message: "Failed to delete gallery image" });
    }
  });

  app.post("/api/schools/:schoolId/gallery/reorder", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const { imageOrders } = req.body;
      
      if (!Array.isArray(imageOrders)) {
        return res.status(400).json({ message: "imageOrders must be an array" });
      }

      // Authentication check
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      
      if (!user || !(await hasSchoolManagementAccess(user, schoolId))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }

      const success = await storage.reorderSchoolGalleryImages(schoolId, imageOrders);
      
      if (!success) {
        return res.status(500).json({ message: "Failed to reorder images" });
      }
      
      res.json({ message: "Gallery images reordered successfully" });
    } catch (error) {
      console.error("Error reordering gallery images:", error);
      res.status(500).json({ message: "Failed to reorder gallery images" });
    }
  });

  app.get("/api/notifications/:userId", async (req, res) => {
    try {
      const { userId } = req.params;
      
      // Automatically cleanup old notifications (30 days) when fetching
      await storage.deleteOldNotifications(30);
      
      const notifications = await storage.getNotificationsByUser(userId);
      res.json(notifications);
    } catch (error) {
      console.error("Error fetching notifications:", error);
      res.status(500).json({ message: "Failed to get notifications" });
    }
  });

  app.delete("/api/notifications/:userId/:notificationId", async (req, res) => {
    try {
      const { userId, notificationId } = req.params;
      const user = await storage.getUserById(userId);
      if (!user) {
        return res.status(404).json({ message: "User not found" });
      }

      const userNotifications = await storage.getNotificationsByUser(userId);
      const belongsToUser = userNotifications.some(notification => notification.id === notificationId);
      if (!belongsToUser) {
        return res.status(404).json({ message: "Notification not found" });
      }

      const deleted = await storage.deleteNotification(notificationId);
      if (!deleted) {
        return res.status(404).json({ message: "Notification not found" });
      }

      res.json({ message: "Notification deleted" });
    } catch (error) {
      console.error("Error deleting notification:", error);
      res.status(500).json({ message: "Failed to delete notification" });
    }
  });

  app.patch("/api/notifications/:notificationId/read", async (req, res) => {
    try {
      const { notificationId } = req.params;
      const success = await storage.markNotificationAsRead(notificationId);
      
      if (!success) {
        return res.status(404).json({ message: "Notification not found" });
      }
      
      res.json({ message: "Notification marked as read" });
    } catch (error) {
      console.error("Error marking notification as read:", error);
      res.status(500).json({ message: "Failed to mark notification as read" });
    }
  });

  app.delete("/api/notifications/user/:userId/clear-all", async (req, res) => {
    try {
      const { userId } = req.params;
      const count = await storage.clearAllNotifications(userId);
      res.json({ message: "All notifications cleared", count });
    } catch (error) {
      console.error("Error clearing notifications:", error);
      res.status(500).json({ message: "Failed to clear notifications" });
    }
  });

  app.post("/api/notifications/cleanup", async (req, res) => {
    try {
      const daysOld = 30; // Delete notifications older than 30 days
      const count = await storage.deleteOldNotifications(daysOld);
      res.json({ message: `Deleted ${count} old notifications` });
    } catch (error) {
      console.error("Error cleaning up notifications:", error);
      res.status(500).json({ message: "Failed to cleanup old notifications" });
    }
  });
  




  
  app.get("/api/schools/:id", async (req, res) => {
    try {
      // First try to get school directly by ID
      let school = await storage.getSchool(req.params.id);
      
      // If not found, resolve an active organization manager membership.
      if (!school) {
        school = await storage.getSchoolByAdminUserId(req.params.id);
      }
      if (!school) {
        const memberships = await db.select({
          schoolId: schools.id,
          role: organizationMemberships.role,
          approvalStatus: organizations.approvalStatus,
        })
          .from(organizationMemberships)
          .innerJoin(organizations, eq(organizationMemberships.organizationId, organizations.id))
          .innerJoin(schools, eq(schools.organizationId, organizations.id))
          .where(and(
            eq(organizationMemberships.userId, req.params.id),
            eq(organizationMemberships.status, "active"),
            eq(organizations.approvalStatus, "approved")
          ));
        const manageable = memberships.find((membership: any) =>
          ["owner", "admin", "yearbook_manager"].includes(membership.role)
        );
        if (manageable) school = await storage.getSchoolById(manageable.schoolId);
      }
      
      if (!school) {
        return res.status(404).json({ message: "School not found" });
      }
      res.json(toPublicSchoolProfile(school));
    } catch (error) {
      console.error("Error in /api/schools/:id:", error);
      res.status(500).json({ message: "Failed to get school" });
    }
  });

  // Update school profile
  app.patch("/api/schools/:id", async (req, res) => {
    try {
      const { username, address, state, email, city, website, name, country, phoneNumber, yearFounded, motto, aboutDescription } = req.body;
      const schoolId = req.params.id;
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ message: "Authentication required" });
      }
      const user = await storage.getUser(authHeader.substring(7));
      if (!user || !(await hasSchoolManagementAccess(user, schoolId, ["owner", "admin"]))) {
        return res.status(403).json({ message: "Organization owner/admin access required" });
      }
      const currentSchool = await storage.getSchoolById(schoolId);
      if (!currentSchool) {
        return res.status(404).json({ message: "School not found" });
      }

      const updateData: any = {};

      if (username !== undefined) {
        if (typeof username !== "string") return res.status(400).json({ message: "Username must be text" });
        const normalizedUsername = username.trim().toLowerCase();
        if (normalizedUsername.length < 3 || normalizedUsername.length > 50 || !/^[a-z0-9_]+$/.test(normalizedUsername)) {
          return res.status(400).json({ message: "Username must be 3–50 characters and use only letters, numbers, and underscores" });
        }
        const existingSchool = await storage.getSchoolByUsername(normalizedUsername);
        if (existingSchool && existingSchool.id !== schoolId) {
          return res.status(400).json({ message: "Username is already taken" });
        }
        updateData.username = normalizedUsername;
      }

      if (name !== undefined) {
        const normalizedName = typeof name === "string" ? name.trim() : "";
        if (!normalizedName) return res.status(400).json({ message: "School name cannot be empty" });
        if (normalizedName !== currentSchool.name) {
          if (currentSchool.lastSchoolNameChange) {
            const lastChange = new Date(currentSchool.lastSchoolNameChange);
            const daysSinceLastChange = (Date.now() - lastChange.getTime()) / (1000 * 60 * 60 * 24);
            if (daysSinceLastChange < 30) {
              const daysRemaining = Math.ceil(30 - daysSinceLastChange);
              return res.status(400).json({ message: `School name can only be changed once every 30 days. Please wait ${daysRemaining} more day${daysRemaining === 1 ? "" : "s"}.` });
            }
          }
          updateData.name = normalizedName;
          updateData.lastSchoolNameChange = new Date();
        }
      }

      if (yearFounded !== undefined) {
        const parsedYear = Number(yearFounded);
        const currentYear = new Date().getFullYear();
        if (!Number.isInteger(parsedYear) || parsedYear < 1000 || parsedYear > currentYear) {
          return res.status(400).json({ message: `Year founded must be a whole year between 1000 and ${currentYear}` });
        }
        updateData.yearFounded = parsedYear;
      }
      if (country !== undefined) {
        const normalizedCountry = typeof country === "string" ? country.trim() : "";
        if (!normalizedCountry) return res.status(400).json({ message: "Country cannot be empty" });
        updateData.country = normalizedCountry;
      }
      if (city !== undefined) {
        const normalizedCity = typeof city === "string" ? city.trim() : "";
        if (!normalizedCity) return res.status(400).json({ message: "City cannot be empty" });
        updateData.city = normalizedCity;
      }
      if (phoneNumber !== undefined) {
        const normalizedPhone = typeof phoneNumber === "string" ? phoneNumber.trim() : "";
        if (!normalizedPhone) return res.status(400).json({ message: "Phone number cannot be empty" });
        updateData.phoneNumber = normalizedPhone;
      }
      if (email !== undefined) {
        const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
        if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
          return res.status(400).json({ message: "Enter a valid school email address" });
        }
        updateData.email = normalizedEmail;
      }
      if (website !== undefined) {
        const normalizedWebsite = typeof website === "string" ? website.trim() : "";
        if (normalizedWebsite) {
          try {
            const parsedWebsite = new URL(normalizedWebsite);
            if (!["http:", "https:"].includes(parsedWebsite.protocol)) throw new Error("Unsupported protocol");
          } catch {
            return res.status(400).json({ message: "Website must be a valid http(s) URL" });
          }
        }
        updateData.website = normalizedWebsite || null;
      }
      if (address !== undefined) updateData.address = typeof address === "string" ? address.trim() || null : null;
      if (state !== undefined) updateData.state = typeof state === "string" ? state.trim() || null : null;
      if (motto !== undefined) updateData.motto = motto;
      if (aboutDescription !== undefined) updateData.aboutDescription = aboutDescription;

      const updatedSchool = await storage.updateSchoolProfile(schoolId, updateData);
      if (!updatedSchool) return res.status(404).json({ message: "School not found" });

      if (currentSchool.organizationId) {
        const organizationUpdates: any = {};
        for (const field of ["name", "address", "state", "email", "city", "country", "phoneNumber", "website", "yearFounded", "aboutDescription"]) {
          if (updateData[field] !== undefined) {
            organizationUpdates[field === "aboutDescription" ? "description" : field] = updateData[field];
          }
        }
        if (Object.keys(organizationUpdates).length) {
          await db.update(organizations).set(organizationUpdates)
            .where(eq(organizations.id, currentSchool.organizationId));
        }
      }
      res.json(updatedSchool);
    } catch (error) {
      console.error("Error updating school profile:", error);
      res.status(500).json({ message: "Failed to update school profile" });
    }
  });

  // Upload school banner endpoint
  app.post("/api/schools/:id/banner", upload.single('schoolBanner'), async (req, res) => {
    try {
      const schoolId = req.params.id;
      const authHeader = req.headers.authorization;
      
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Authentication required' });
      }
      
      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      
      if (!user || !(await hasSchoolManagementAccess(user, schoolId))) {
        return res.status(403).json({ message: 'Organization administrator access required' });
      }

      const school = await storage.getSchoolById(schoolId);
      if (!school) {
        return res.status(404).json({ message: 'Organization not found' });
      }
      
      if (!req.file) {
        return res.status(400).json({ message: "No banner file uploaded" });
      }
      
      const bannerPath = req.file.path;
      const uploadedFilePath = path.join(process.cwd(), bannerPath);
      
      // Get the school to check for existing banner
      const existingSchool = await storage.getSchoolById(schoolId);
      
      if (!existingSchool) {
        return res.status(404).json({ message: "School not found" });
      }
      
      // Delete old banner from Cloudinary if exists
      if (existingSchool.coverPhotoCloudinaryId) {
        await deleteFromCloudinary(existingSchool.coverPhotoCloudinaryId);
      }
      
      let bannerUrl = bannerPath;
      let cloudinaryPublicId = null;
      
      // Try to upload to Cloudinary
      try {
        const cloudinaryResult = await uploadToCloudinary(
          uploadedFilePath,
          `schools/${schoolId}/banner`,
          {
            public_id: `banner_${schoolId}_${Date.now()}`,
            overwrite: true
          }
        );
        bannerUrl = cloudinaryResult.secureUrl;
        cloudinaryPublicId = cloudinaryResult.publicId;
        // Clean up local file after successful upload
        await fs.unlink(uploadedFilePath);
      } catch (error) {
        console.error('Failed to upload banner to Cloudinary, using local file:', error);
        // Keep local file as fallback
      }
      
      // Update school with new banner
      const updatedSchool = await storage.updateSchoolBanner(schoolId, bannerUrl, cloudinaryPublicId);
      
      if (!updatedSchool) {
        return res.status(404).json({ message: "School not found" });
      }
      
      res.json({ 
        message: "Banner uploaded successfully",
        bannerUrl: bannerUrl.startsWith('http') ? bannerUrl : `/public/${bannerUrl}`,
        school: updatedSchool
      });
    } catch (error) {
      console.error("Error uploading school banner:", error);
      res.status(500).json({ message: "Failed to upload school banner" });
    }
  });

  // Upload school logo endpoint
  app.post("/api/schools/:id/logo", upload.single('schoolLogo'), async (req, res) => {
    try {
      const schoolId = req.params.id;
      const authHeader = req.headers.authorization;
      
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Authentication required' });
      }
      
      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      
      if (!user || !(await hasSchoolManagementAccess(user, schoolId))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }
      
      if (!req.file) {
        return res.status(400).json({ message: "No logo file uploaded" });
      }
      
      const logoPath = req.file.path;
      const uploadedFilePath = path.join(process.cwd(), logoPath);
      
      // Get the school to check for existing logo
      const existingSchool = await storage.getSchoolById(schoolId);
      
      if (!existingSchool) {
        return res.status(404).json({ message: "School not found" });
      }
      
      // Delete old logo from Cloudinary if exists
      if (existingSchool.logoCloudinaryId) {
        await deleteFromCloudinary(existingSchool.logoCloudinaryId);
      }
      // Delete old local logo file if it exists
      if (existingSchool.logo && !existingSchool.logo.includes('cloudinary.com')) {
        try {
          await fs.unlink(existingSchool.logo);
          console.log(`Deleted old logo: ${existingSchool.logo}`);
        } catch (error) {
          console.log(`Could not delete old logo: ${existingSchool.logo}`, error);
        }
      }
      
      // Upload to Cloudinary with organized folder structure
      let logoUrl = logoPath;
      let cloudinaryPublicId: string | null = null;
      
      try {
        // Generate organized folder path
        const folderPath = generateFolderPath(
          existingSchool.name,
          existingSchool.schoolCode,
          'logo'
        );
        
        const cloudinaryResult = await uploadToCloudinary(
          uploadedFilePath,
          folderPath
        );
        logoUrl = cloudinaryResult.secureUrl;
        cloudinaryPublicId = cloudinaryResult.publicId;
        // Clean up local file after successful upload
        await fs.unlink(uploadedFilePath);
      } catch (error) {
        console.error('Failed to upload logo to Cloudinary, using local file:', error);
        // Keep local file as fallback
      }
      
      // Update school with new logo
      const updatedSchool = await storage.updateSchoolLogo(schoolId, logoUrl, cloudinaryPublicId);
      
      if (!updatedSchool) {
        return res.status(404).json({ message: "School not found" });
      }
      
      res.json({ 
        message: "Logo uploaded successfully",
        logoUrl: logoUrl.startsWith('http') ? logoUrl : `/public/${logoUrl}`,
        school: updatedSchool
      });
    } catch (error) {
      console.error("Error uploading school logo:", error);
      res.status(500).json({ message: "Failed to upload school logo" });
    }
  });

  // Get public school profile with yearbooks and memories (by schoolId - legacy)
  app.get("/api/schools/profile/:schoolId", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const school = await storage.getSchool(schoolId);
      
      if (!school) {
        return res.status(404).json({ message: "School not found" });
      }
      
      // Get published yearbooks for this school with front covers from yearbook_pages
      const publishedYearbooks = await storage.getAllPublishedYearbooks(schoolId);
      
      // Fetch only the 20 most recent approved memories at the database level.
      const approvedMemories = await db.select({
        id: memories.id,
        title: memories.title,
        imageUrl: memories.imageUrl,
        cloudinaryPublicId: memories.cloudinaryPublicId,
        eventDate: memories.eventDate,
        year: memories.year
      }).from(memories)
        .where(and(
          eq(memories.schoolId, schoolId),
          eq(memories.status, "approved")
        ))
        .orderBy(desc(memories.createdAt))
        .limit(20);
      const formattedMemories = approvedMemories.map(memory => ({
        id: memory.id,
        title: memory.title,
        imageUrl: getMemoryImageUrl(memory.imageUrl, memory.cloudinaryPublicId),
        eventDate: memory.eventDate,
        year: memory.year
      }));
      
      // Return public school info
      res.json({
        school: {
          id: school.id,
          organizationId: school.organizationId,
          username: school.username,
          name: school.name,
          logo: school.logo,
          coverPhoto: school.coverPhoto,
          motto: school.motto,
          aboutDescription: school.aboutDescription,
          city: school.city,
          country: school.country,
          yearFounded: school.yearFounded,
          website: school.website,
        },
        yearbooks: publishedYearbooks,
        memories: formattedMemories
      });
    } catch (error) {
      console.error("Error fetching school profile:", error);
      res.status(500).json({ message: "Failed to fetch school profile" });
    }
  });

  // Get public school profile by username with yearbooks and memories
  app.get("/api/schools/profile-by-username/:username", async (req, res) => {
    try {
      const { username } = req.params;
      const school = await storage.getSchoolByUsername(username);
      
      if (!school) {
        return res.status(404).json({ message: "School not found" });
      }
      
      // Get published yearbooks for this school with front covers from yearbook_pages
      const publishedYearbooks = await storage.getAllPublishedYearbooks(school.id);
      
      // Fetch only the 20 most recent approved memories at the database level.
      const approvedMemories = await db.select({
        id: memories.id,
        title: memories.title,
        imageUrl: memories.imageUrl,
        cloudinaryPublicId: memories.cloudinaryPublicId,
        eventDate: memories.eventDate,
        year: memories.year
      }).from(memories)
        .where(and(
          eq(memories.schoolId, school.id),
          eq(memories.status, "approved")
        ))
        .orderBy(desc(memories.createdAt))
        .limit(20);
      const formattedMemories = approvedMemories.map(memory => ({
        id: memory.id,
        title: memory.title,
        imageUrl: getMemoryImageUrl(memory.imageUrl, memory.cloudinaryPublicId),
        eventDate: memory.eventDate,
        year: memory.year
      }));
      
      // Return public school info
      res.json({
        school: {
          id: school.id,
          organizationId: school.organizationId || null,
          username: school.username,
          name: school.name,
          logo: school.logo,
          coverPhoto: school.coverPhoto,
          motto: school.motto,
          aboutDescription: school.aboutDescription,
          city: school.city,
          country: school.country,
          state: school.state,
          address: school.address,
          yearFounded: school.yearFounded,
          website: school.website,
        },
        yearbooks: publishedYearbooks,
        memories: formattedMemories
      });
    } catch (error) {
      console.error("Error fetching school profile by username:", error);
      res.status(500).json({ message: "Failed to fetch school profile" });
    }
  });

  // Get school stats (memories and yearbooks)
  app.get("/api/schools/:schoolId/stats", async (req, res) => {
    try {
      const { schoolId } = req.params;

      // Count only currently active, published Yearbook publications.
      // This matches the public Yearbooks tab, which excludes deactivated publications.
      const [memoryResult, yearbookResult] = await Promise.all([
        db.select({ count: sql<number>`count(*)::int` })
          .from(memories)
          .where(and(eq(memories.schoolId, schoolId), eq(memories.status, "approved"))),
        db.select({ count: sql<number>`count(distinct ${yearbooks.id})::int` })
          .from(yearbooks)
          .innerJoin(organizationBooks, and(
            eq(organizationBooks.yearbookId, yearbooks.id),
            eq(organizationBooks.schoolId, schoolId),
            eq(organizationBooks.bookType, "yearbook"),
            eq(organizationBooks.status, "published"),
            eq(organizationBooks.isActive, true),
          ))
          .where(and(eq(yearbooks.schoolId, schoolId), eq(yearbooks.isPublished, true)))
      ]);

      res.json({
        memoriesCount: Number(memoryResult[0]?.count || 0),
        yearbooksCount: Number(yearbookResult[0]?.count || 0)
      });
    } catch (error) {
      console.error("Error fetching school stats:", error);
      res.status(500).json({ message: "Failed to fetch school stats" });
    }
  });


  app.get("/api/schools/:schoolId/memories-all", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const allMemories = await storage.getMemoriesBySchool(schoolId);
      const authHeader = req.headers.authorization;
      const viewer = authHeader?.startsWith("Bearer ")
        ? await storage.getUser(authHeader.substring(7))
        : undefined;
      const canManageSchool = viewer && !isPlatformSuperAdmin(viewer)
        ? await hasSchoolManagementAccess(viewer, schoolId)
        : false;

      const approvedMemories = allMemories
        .filter(m => m.status === "approved")
        .map(m => ({
          id: m.id,
          title: m.title,
          description: m.description,
          imageUrl: getMemoryImageUrl(m.imageUrl, m.cloudinaryPublicId),
          cloudinaryPublicId: m.cloudinaryPublicId,
          eventDate: m.eventDate,
          year: m.year,
          category: m.category,
          uploadedBy: m.uploadedBy,
          canDelete: !!viewer && (m.userId === viewer.id || canManageSchool),
        }));

      res.json(approvedMemories);
    } catch (error) {
      console.error("Error fetching school memories:", error);
      res.status(500).json({ message: "Failed to fetch school memories" });
    }
  });

  // Get all published yearbooks for a school (for yearbooks tab)
  app.get("/api/schools/:schoolId/yearbooks-all", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const activeYearbookPublications = await db.select({ yearbookId: organizationBooks.yearbookId })
        .from(organizationBooks)
        .where(and(
          eq(organizationBooks.schoolId, schoolId),
          eq(organizationBooks.bookType, "yearbook"),
          eq(organizationBooks.status, "published"),
          eq(organizationBooks.isActive, true),
        ));
      const activeYearbookIds = [...new Set(activeYearbookPublications
        .map(publication => publication.yearbookId)
        .filter((id): id is string => Boolean(id)))];
      const publishedYearbooks = activeYearbookIds.length
        ? await db.select().from(yearbooks).where(and(
            eq(yearbooks.schoolId, schoolId),
            eq(yearbooks.isPublished, true),
            inArray(yearbooks.id, activeYearbookIds),
          ))
        : [];

      const yearbookIds = publishedYearbooks.map(yearbook => yearbook.id);
      const coverPages = yearbookIds.length
        ? await db.select({
            yearbookId: yearbookPages.yearbookId,
            pageType: yearbookPages.pageType,
            imageUrl: yearbookPages.imageUrl
          })
          .from(yearbookPages)
          .where(and(
            inArray(yearbookPages.yearbookId, yearbookIds),
            inArray(yearbookPages.pageType, ["front_cover", "back_cover"])
          ))
        : [];

      const coversByYearbook = new Map<string, { front?: string; back?: string }>();
      for (const cover of coverPages) {
        const existing = coversByYearbook.get(cover.yearbookId) || {};
        if (cover.pageType === "front_cover") existing.front = cover.imageUrl;
        if (cover.pageType === "back_cover") existing.back = cover.imageUrl;
        coversByYearbook.set(cover.yearbookId, existing);
      }

      res.json(publishedYearbooks.map(yearbook => {
        const covers = coversByYearbook.get(yearbook.id);
        return {
          id: yearbook.id,
          year: yearbook.year,
          title: yearbook.title,
          frontCoverUrl: covers?.front || yearbook.frontCoverUrl,
          backCoverUrl: covers?.back || yearbook.backCoverUrl,
          isFree: yearbook.isFree,
          price: yearbook.price,
          orientation: yearbook.orientation,
          uploadType: yearbook.uploadType
        };
      }));
    } catch (error) {
      console.error("Error fetching school yearbooks:", error);
      res.status(500).json({ message: "Failed to fetch school yearbooks" });
    }
  });

  // Get login activity for a user
  app.get("/api/users/:userId/login-activity", async (req, res) => {
    try {
      const { userId } = req.params;
      const authHeader = req.headers.authorization;
      
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Authentication required' });
      }
      
      const requestingUserId = authHeader.substring(7);
      
      // Users can only view their own login activity
      if (requestingUserId !== userId) {
        return res.status(403).json({ message: 'Access denied' });
      }
      
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 10;
      const activities = await storage.getLoginActivitiesByUser(userId, limit);
      
      res.json(activities);
    } catch (error) {
      console.error("Error fetching login activity:", error);
      res.status(500).json({ message: "Failed to fetch login activity" });
    }
  });

  // Get most recent login for a user
  app.get("/api/users/:userId/recent-login", async (req, res) => {
    try {
      const { userId } = req.params;
      const authHeader = req.headers.authorization;
      
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Authentication required' });
      }
      
      const requestingUserId = authHeader.substring(7);
      
      // Users can only view their own login activity
      if (requestingUserId !== userId) {
        return res.status(403).json({ message: 'Access denied' });
      }
      
      const recentLogin = await storage.getMostRecentLogin(userId);
      
      if (!recentLogin) {
        return res.status(404).json({ message: "No login activity found" });
      }
      
      res.json(recentLogin);
    } catch (error) {
      console.error("Error fetching recent login:", error);
      res.status(500).json({ message: "Failed to fetch recent login" });
    }
  });

  // Check username availability
  app.post("/api/users/check-username", async (req, res) => {
    try {
      const { username, currentUserId } = req.body;
      
      if (!username) {
        return res.status(400).json({ 
          available: false, 
          message: "Username is required" 
        });
      }
      
      // Check if username already exists
      const existingUser = await storage.getUserByUsername(username);
      
      if (existingUser) {
        // If it's the current user's own username, it's available for them
        if (currentUserId && existingUser.id === currentUserId) {
          return res.json({ 
            available: true, 
            message: "This is your current username" 
          });
        }
        
        return res.json({ 
          available: false, 
          message: "Username is already taken" 
        });
      }
      
      // Username is available
      res.json({ 
        available: true, 
        message: "Username is available" 
      });
    } catch (error) {
      console.error("Error checking username availability:", error);
      res.status(500).json({ 
        available: false, 
        message: "Failed to check username availability" 
      });
    }
  });


  // Permanently delete a viewer account after verifying the authenticated user's password.
  app.post("/api/auth/delete-account", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const currentUser = await storage.getUserWithPassword(userId);
      if (!currentUser || currentUser.userType !== "viewer") {
        return res.status(401).json({ message: "Invalid viewer account" });
      }

      const { currentPassword } = req.body || {};
      if (typeof currentPassword !== "string" || !currentPassword) {
        return res.status(400).json({ message: "Current password is required" });
      }
      if (!(await comparePassword(currentPassword, currentUser.password))) {
        return res.status(401).json({ message: "Current password is incorrect" });
      }

      const ownedMemories = await storage.getMemoriesByUser(userId);
      const cloudinaryIds = ownedMemories
        .map((memory) => memory.cloudinaryPublicId)
        .filter((publicId): publicId is string => Boolean(publicId));
      const profileImage = currentUser.profileImage;

      const deleted = await storage.deleteViewerAccount(userId);
      if (!deleted) {
        return res.status(404).json({ message: "Viewer account not found" });
      }

      const extractCloudinaryPublicId = (url: string | null | undefined) => {
        if (!url || !url.includes("cloudinary.com")) return null;
        const marker = "/upload/";
        const markerIndex = url.indexOf(marker);
        if (markerIndex < 0) return null;
        let publicId = url.slice(markerIndex + marker.length).split("?")[0];
        publicId = publicId.replace(/^v\d+\//, "").replace(/\.[^/.]+$/, "");
        return publicId || null;
      };

      const profileCloudinaryId = extractCloudinaryPublicId(profileImage);
      const allCloudinaryIds = Array.from(new Set([...cloudinaryIds, ...(profileCloudinaryId ? [profileCloudinaryId] : [])]));
      await Promise.all(allCloudinaryIds.map(async (publicId) => {
        try {
          await deleteFromCloudinary(publicId);
        } catch (error) {
          console.warn("Could not delete viewer Cloudinary asset:", publicId, error);
        }
      }));

      const localAssetUrls = [profileImage, ...ownedMemories.map((memory) => memory.imageUrl)]
        .filter((url): url is string => Boolean(url) && !url.includes("cloudinary.com"));
      const uploadsRoot = path.resolve(process.cwd(), "public/uploads");
      await Promise.all(localAssetUrls.map(async (url) => {
        const relativeUrl = url.replace(/^\/+/, "").replace(/^public\//, "");
        const localPath = path.resolve(process.cwd(), "public", relativeUrl);
        if (!localPath.startsWith(uploadsRoot + path.sep)) return;
        try {
          await fs.unlink(localPath);
        } catch (error: any) {
          if (error?.code !== "ENOENT") console.warn("Could not delete viewer local asset:", localPath, error);
        }
      }));

      return res.json({ message: "Account deleted successfully" });
    } catch (error) {
      console.error("Error deleting viewer account:", error);
      return res.status(500).json({ message: "Unable to delete account right now. Please try again." });
    }
  });

  // Permanently delete the authenticated school account after password and username confirmation.
  // This reuses storage.deleteSchool, the authoritative school deletion flow.
  app.post("/api/auth/delete-school-account", requireAuth, async (req: any, res) => {
    try {
      const currentUser = await storage.getUserWithPassword(req.user.id);
      if (!currentUser || currentUser.userType !== "school" || !currentUser.schoolId) {
        return res.status(403).json({ message: "Only an authenticated school account can perform this action" });
      }

      const { currentPassword, confirmationUsername } = req.body || {};
      if (typeof currentPassword !== "string" || !currentPassword) {
        return res.status(400).json({ message: "Current password is required" });
      }
      if (typeof confirmationUsername !== "string" || confirmationUsername.trim() !== currentUser.username) {
        return res.status(400).json({ message: "Type your school username exactly to confirm deletion" });
      }
      if (!(await comparePassword(currentPassword, currentUser.password))) {
        return res.status(401).json({ message: "Current password is incorrect" });
      }

      const school = await storage.getSchool(currentUser.schoolId);
      if (!school) {
        return res.status(404).json({ message: "School account not found" });
      }

      const deleted = await storage.deleteSchool(currentUser.schoolId);
      if (!deleted) {
        return res.status(404).json({ message: "School account was not deleted" });
      }

      // Published Yearbook and Other assets are deliberately retained for buyers.
      return res.json({ message: "School account deleted successfully" });
    } catch (error) {
      console.error("Error deleting school account:", error);
      return res.status(500).json({ message: "The school account was not deleted. Please try again." });
    }
  });

  // Update user profile (email, username, fullName, password) - MUST come before /api/users/:id
  app.patch("/api/users/profile", async (req, res) => {
    try {
      const { email, username, fullName, currentPassword, newPassword, confirmPassword } = req.body;
      const authHeader = req.headers.authorization;
      
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Authorization required' });
      }
      
      const userId = authHeader.substring(7); // Remove 'Bearer ' prefix
      
      // Get current user
      const currentUser = await storage.getUserById(userId);
      
      if (!currentUser) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // If changing password, verify the current password and hash the replacement.
      let hashedNewPassword: string | undefined;
      if (newPassword !== undefined) {
        if (typeof newPassword !== "string" || newPassword.length < 8) {
          return res.status(400).json({ message: "New password must be at least 8 characters" });
        }
        if (newPassword !== confirmPassword) {
          return res.status(400).json({ message: "New password and confirmation do not match" });
        }
        if (typeof currentPassword !== "string" || !currentPassword) {
          return res.status(400).json({ message: "Current password required" });
        }

        const isCurrentPasswordValid = await comparePassword(currentPassword, currentUser.password);
        if (!isCurrentPasswordValid) {
          return res.status(400).json({ message: "Current password is incorrect" });
        }

        hashedNewPassword = await hashPassword(newPassword);
      }
      
      // Prepare update data
      const updateData: any = {};
      if (email !== undefined) updateData.email = email;
      if (username !== undefined) updateData.username = username;
      if (fullName !== undefined) updateData.fullName = fullName;
      if (hashedNewPassword) updateData.password = hashedNewPassword;
      
      // Check if there's anything to update
      if (Object.keys(updateData).length === 0) {
        // Return current user data unchanged
        const { password, ...safeUser } = currentUser;
        return res.json(safeUser);
      }
      
      const updatedUser = await storage.updateUserProfile(userId, updateData);
      
      if (!updatedUser) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // Return user without password
      const { password, ...safeUser } = updatedUser;
      res.json(safeUser);
    } catch (error) {
      console.error("Error updating user profile:", error);
      res.status(500).json({ message: "Failed to update user profile" });
    }
  });

  // Update user privacy settings and profile
  app.patch("/api/users/:id", requireAuth, async (req: any, res) => {
    try {
      const { phoneNumber, username, fullName } = req.body;
      const userId = req.params.id;
      if (req.user.id !== userId) {
        return res.status(403).json({ message: "You can only update your own account" });
      }
      
      // Validate that only allowed fields are being updated
      const updateData: any = {};
      if (phoneNumber !== undefined) updateData.phoneNumber = phoneNumber;
      if (fullName !== undefined) {
        const normalizedFullName = typeof fullName === "string" ? fullName.trim() : "";
        if (!normalizedFullName) {
          return res.status(400).json({ message: "Name cannot be empty" });
        }
        updateData.fullName = normalizedFullName;
      }
      
      // Handle username update separately with validation
      if (username !== undefined) {
        const normalizedUsername = typeof username === "string" ? username.trim().toLowerCase() : "";
        if (normalizedUsername.length < 3) {
          return res.status(400).json({ message: "Username must be at least 3 characters" });
        }
        
        const currentUser = await storage.getUserById(userId);
        if (!currentUser) {
          return res.status(404).json({ message: "User not found" });
        }

        // Do not consume the cooldown when the username was not changed.
        if (normalizedUsername === currentUser.username) {
          delete updateData.username;
        } else {
          // Check if username is already taken by another user
          const existingUser = await storage.getUserByUsername(normalizedUsername);
          if (existingUser && existingUser.id !== userId) {
            return res.status(400).json({ message: "Username is already taken" });
          }
          
          // Check 14-day cooldown for username changes
          if (currentUser.lastUsernameChange) {
            const daysSinceLastChange = (Date.now() - new Date(currentUser.lastUsernameChange).getTime()) / (1000 * 60 * 60 * 24);
            if (daysSinceLastChange < 14) {
              const daysRemaining = Math.ceil(14 - daysSinceLastChange);
              return res.status(400).json({ 
                message: `Username can only be changed once every 14 days. Please wait ${daysRemaining} more day${daysRemaining !== 1 ? 's' : ''}.`
              });
            }
          }
          
          updateData.username = normalizedUsername;
          updateData.lastUsernameChange = new Date();
        }
      }
      
      // Check if there's anything to update
      if (Object.keys(updateData).length === 0) {
        // Return current user data unchanged
        const currentUser = await storage.getUserById(userId);
        if (!currentUser) {
          return res.status(404).json({ message: "User not found" });
        }
        const { password, ...safeUser } = currentUser;
        return res.json(safeUser);
      }
      
      // Use the profile updater for name/username changes and the privacy
      // updater when only privacy fields are being changed.
      let updatedUser;
      if (username !== undefined || fullName !== undefined) {
        updatedUser = await storage.updateUserProfile(userId, updateData);
      } else {
        updatedUser = await storage.updateUserPrivacySettings(userId, updateData);
      }
      
      if (!updatedUser) {
        return res.status(404).json({ message: "User not found" });
      }
      
      // Return user without password
      const { password, ...safeUser } = updatedUser;
      res.json(safeUser);
    } catch (error) {
      console.error("Error updating user settings:", error);
      res.status(500).json({ message: "Failed to update user settings" });
    }
  });

  // Test endpoint to debug auth headers
  app.get("/api/test-auth", async (req, res) => {
    const authHeader = req.headers.authorization;
    console.log("[TEST] Auth header received:", authHeader);
    res.json({ 
      hasAuthHeader: !!authHeader,
      authHeader: authHeader || null,
      userId: authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null
    });
  });

  // Currency preference update endpoint
  app.put("/api/users/currency", async (req, res) => {
    try {
      const { preferredCurrency } = req.body;
      const authHeader = req.headers.authorization;
      
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Authorization required' });
      }
      
      const userId = authHeader.substring(7); // Remove 'Bearer ' prefix
      
      // Validate currency value
      if (!preferredCurrency || preferredCurrency !== 'NGN') {
        return res.status(400).json({ error: "Invalid currency preference" });
      }

      const updatedUser = await storage.updateUserProfile(userId, { preferredCurrency });
      
      if (!updatedUser) {
        return res.status(404).json({ error: "User not found" });
      }

      res.json({ message: "Currency preference updated successfully", user: updatedUser });
    } catch (error) {
      console.error('Error updating currency preference:', error);
      res.status(500).json({ error: "Failed to update currency preference" });
    }
  });

  // Update profile image (preset selection)
  app.patch("/api/users/:id/profile-image", async (req, res) => {
    try {
      const userId = req.params.id;
      const { imageUrl, imageType } = req.body; // imageType: 'preset' or 'yearbook'
      
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Authorization required' });
      }
      
      const requestingUserId = authHeader.substring(7);
      
      // Verify user is updating their own profile
      if (userId !== requestingUserId) {
        return res.status(403).json({ message: 'Unauthorized to update this profile' });
      }
      
      // Validate image URL
      if (!imageUrl) {
        return res.status(400).json({ message: 'Image URL is required' });
      }
      
      // Preset photos have been replaced with solid color SVG profiles. Keep
      // the accepted format strict because this value is later rendered as an
      // image URL throughout the app.
      if (imageType === 'preset') {
        const validPresets = [
          '/assets/avatars/professional_avatar__d707ef6a.jpg',
          '/assets/avatars/professional_avatar__91ae62b7.jpg',
          '/assets/avatars/professional_avatar__5f52401e.jpg',
          '/assets/avatars/professional_avatar__0525eae9.jpg',
          '/assets/avatars/professional_avatar__b5b3619d.jpg',
          '/assets/avatars/professional_avatar__9701d4e2.jpg',
          '/assets/avatars/professional_avatar__77f26f6b.jpg',
          '/assets/avatars/professional_avatar__1476bfc5.jpg',
        ];
        
        if (!validPresets.includes(imageUrl)) {
          return res.status(400).json({ message: 'Invalid preset avatar' });
        }
      }

      if (imageType === 'color') {
        let decodedSvg = '';
        try {
          if (!imageUrl.startsWith('data:image/svg+xml,')) {
            throw new Error('Invalid color profile format');
          }
          decodedSvg = decodeURIComponent(imageUrl.slice('data:image/svg+xml,'.length));
        } catch {
          return res.status(400).json({ message: 'Invalid profile color' });
        }

        const isSolidColorSvg =
          /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="#[0-9a-fA-F]{6}"><\/rect><\/svg>$/.test(decodedSvg) ||
          /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="#[0-9a-fA-F]{6}"\/><\/svg>$/.test(decodedSvg);

        if (!isSolidColorSvg) {
          return res.status(400).json({ message: 'Invalid profile color' });
        }
      }
      
      // Update user profile image
      const updatedUser = await storage.updateUserProfile(userId, { profileImage: imageUrl });
      
      if (!updatedUser) {
        return res.status(404).json({ message: 'User not found' });
      }
      
      const { password, ...safeUser } = updatedUser;
      res.json(safeUser);
    } catch (error) {
      console.error('Error updating profile image:', error);
      res.status(500).json({ message: 'Failed to update profile image' });
    }
  });

  // Upload profile image file (for yearbook photo or custom upload)
  app.post("/api/users/:id/profile-image", upload.single('profileImage'), async (req, res) => {
    try {
      const userId = req.params.id;
      
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Authentication required' });
      }
      
      const requestingUserId = authHeader.substring(7);
      
      // Verify user is updating their own profile
      if (userId !== requestingUserId) {
        return res.status(403).json({ message: 'Unauthorized to update this profile' });
      }
      
      if (!req.file) {
        return res.status(400).json({ message: 'No image file uploaded' });
      }
      
      const imagePath = req.file.path;
      const uploadedFilePath = path.join(process.cwd(), imagePath);
      
      // Get the user to check for existing profile image
      const existingUser = await storage.getUserById(userId);
      
      if (!existingUser) {
        return res.status(404).json({ message: 'User not found' });
      }
      
      // Delete old profile image from Cloudinary if exists
      if (existingUser.profileImage && existingUser.profileImage.includes('cloudinary.com')) {
        // Extract public_id from cloudinary URL and delete
        const urlParts = existingUser.profileImage.split('/');
        const publicIdWithExt = urlParts.slice(7).join('/'); // Get everything after '/upload/'
        const publicId = publicIdWithExt.replace(/\.[^/.]+$/, ''); // Remove extension
        try {
          await deleteFromCloudinary(publicId);
        } catch (error) {
          console.log(`Could not delete old profile image from Cloudinary:`, error);
        }
      }
      
      // Upload to Cloudinary
      let imageUrl = imagePath;
      
      try {
        const cloudinaryResult = await uploadToCloudinary(
          uploadedFilePath,
          `profiles/${userId}`,
          {
            public_id: `profile_${userId}_${Date.now()}`,
            overwrite: true
          }
        );
        imageUrl = cloudinaryResult.secureUrl;
        
        // Clean up local file after successful upload
        await fs.unlink(uploadedFilePath);
      } catch (error) {
        console.error('Failed to upload to Cloudinary:', error);
        // Clean up local file
        try {
          await fs.unlink(uploadedFilePath);
        } catch {}
        return res.status(500).json({ message: 'Failed to upload image' });
      }
      
      // Update user profile image
      const updatedUser = await storage.updateUserProfile(userId, { profileImage: imageUrl });
      
      if (!updatedUser) {
        return res.status(500).json({ message: 'Failed to update user profile' });
      }
      
      const { password, ...safeUser } = updatedUser;
      res.json(safeUser);
    } catch (error) {
      console.error('Error uploading profile image:', error);
      res.status(500).json({ message: 'Failed to upload profile image' });
    }
  });

  // Memory routes
  // IMPORTANT: Specific routes must come before general patterns to avoid conflicts
  
  // Get pending memories for a school (requires school admin authentication)
  app.get("/api/memories/school/:schoolId/pending", async (req, res) => {
    console.log("=== PENDING MEMORIES ROUTE START ===");
    try {
      const { schoolId } = req.params;
      console.log("1. SchoolId:", schoolId);
      
      // Authentication check
      const authHeader = req.headers.authorization;
      console.log("2. Auth header:", authHeader ? "Present" : "Missing");
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        console.log("AUTH FAIL: No Bearer token");
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      console.log("3. User ID:", userId);
      const user = await storage.getUser(userId);
      console.log("4. User found:", user ? user.userType : "Not found");
      
      if (!user || !(await hasSchoolManagementAccess(user, schoolId))) {
        console.log("AUTH FAIL: User is not an active organization manager");
        return res.status(403).json({ message: "Organization administrator access required" });
      }

      console.log("7. About to call getSimplePendingMemories");
      // SIMPLE WORKING SOLUTION: Use helper function
      const rawMemories = await getSimplePendingMemories(schoolId);
      console.log("8. Got memories:", rawMemories ? rawMemories.length : "null");
      
      // Transform snake_case DB fields to camelCase for frontend compatibility
      const pendingMemories = rawMemories.map(memory => ({
        id: memory.id,
        title: memory.title,
        description: memory.description,
        imageUrl: getMemoryImageUrl(memory.image_url, memory.cloudinary_public_id),
        cloudinaryPublicId: memory.cloudinary_public_id,
        mediaType: memory.media_type,
        eventDate: memory.event_date,
        year: memory.year,
        category: memory.category,
        status: memory.status,
        uploadedBy: memory.uploaded_by,
        createdAt: memory.created_at
      }));
      
      // Prevent caching to avoid 304 responses for pending data
      res.setHeader('Cache-Control', 'no-store');
      res.json(pendingMemories);
      console.log("9. Response sent successfully");
    } catch (error) {
      console.error("ERROR in pending memories route:", error);
      res.status(500).json({ message: "Failed to fetch pending memories" });
    }
  });

  // Lightweight count used by the organization dashboard notification badge.
  // Keep this specific route before the /:schoolId/:year route below.
  app.get("/api/memories/school/:schoolId/pending-count", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      if (!user || !(await hasSchoolManagementAccess(user, schoolId))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }

      const pendingMemories = await getSimplePendingMemories(schoolId);
      res.setHeader("Cache-Control", "no-store");
      return res.json({ count: pendingMemories?.length || 0 });
    } catch (error) {
      console.error("Error fetching pending memories count:", error);
      return res.status(500).json({ message: "Failed to fetch pending memories count" });
    }
  });

  app.get("/api/memories/school/:schoolId/:year", async (req, res) => {
    try {
      const { schoolId, year } = req.params;
      
      const validYear = validateYear(year);
      if (validYear === null) {
        return res.status(400).json({ error: "Invalid or missing year parameter" });
      }
      
      const allMemories = await storage.getMemoriesBySchoolAndYear(schoolId, validYear);
      // Filter out pending memories - only show approved memories in public uploads section
      const approvedMemories = allMemories
        .filter(memory => memory.status === 'approved')
        .map(memory => ({
          ...memory,
          imageUrl: getMemoryImageUrl(memory.imageUrl, memory.cloudinaryPublicId),
        }));
      res.json(approvedMemories);
    } catch (error) {
      res.status(500).json({ message: "Failed to get memories" });
    }
  });

  // Public memory feeds include a server-calculated delete permission for the
  // authenticated viewer. The DELETE route independently rechecks authorization.
  const addMemoryDeletePermissions = async (memoriesToFormat: any[], viewer: any) => {
    return Promise.all(memoriesToFormat.map(async (memory) => {
      const canManageSchool = viewer && !isPlatformSuperAdmin(viewer)
        ? await hasSchoolManagementAccess(viewer, memory.schoolId)
        : false;
      return {
        ...memory,
        imageUrl: getMemoryImageUrl(memory.imageUrl, memory.cloudinaryPublicId),
        canDelete: !!viewer && (memory.userId === viewer.id || canManageSchool),
      };
    }));
  };

  // Get tagged memories for a user (approved only)
  app.get("/api/memories/tagged/:userId", async (req, res) => {
    try {
      const { userId } = req.params;
      const authHeader = req.headers.authorization;
      const viewer = authHeader?.startsWith("Bearer ")
        ? await storage.getUser(authHeader.substring(7))
        : undefined;
      const taggedMemories = await storage.getTaggedMemoriesByUser(userId);
      res.json(await addMemoryDeletePermissions(taggedMemories, viewer));
    } catch (error) {
      console.error("Error fetching tagged memories:", error);
      res.status(500).json({ message: "Failed to fetch tagged memories" });
    }
  });

  app.get("/api/memories/user/:userId", async (req, res) => {
    try {
      const { userId } = req.params;
      const authHeader = req.headers.authorization;
      const viewer = authHeader?.startsWith("Bearer ")
        ? await storage.getUser(authHeader.substring(7))
        : undefined;
      const userMemories = await storage.getMemoriesByUser(userId);
      res.json(await addMemoryDeletePermissions(userMemories, viewer));
    } catch (error) {
      console.error("Error fetching user memories:", error);
      res.status(500).json({ message: "Failed to fetch user memories" });
    }
  });

  app.post("/api/memories", upload.single('memoryFile'), async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ message: "No file uploaded" });
      }

      const { title, description, eventDate, year, category, schoolId, uploadedBy } = req.body;
      
      // Validate year parameter
      if (!year || isNaN(parseInt(year, 10))) {
        return res.status(400).json({ error: "Invalid or missing year parameter" });
      }
      
      // Check if user is authenticated and get user type
      let memoryStatus = 'pending'; // Default to pending for moderation
      let uploaderName = uploadedBy || null;
      let uploaderUserId: string | null = null;
      
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const userId = authHeader.substring(7);
        uploaderUserId = userId;
        const user = await storage.getUser(userId);
        
        // Only active organization managers and platform admins can auto-approve uploads.
        if (user && await hasSchoolManagementAccess(user, schoolId)) {
          memoryStatus = 'approved';
          uploaderName = user.fullName;
        } else if (user) {
          // For viewers, etc. - set their name as uploader
          uploaderName = user.fullName;
        }
      }
      
      // Upload to Cloudinary and determine media type
      const uploadedFilePath = path.join(process.cwd(), 'public/uploads/memories', file.filename);
      const mediaType = file.mimetype.startsWith('video/') ? 'video' : 'image';
      
      // Images must live in durable storage. A local upload path only survives
      // for the lifetime of the running server and becomes a broken URL after a
      // restart or redeploy, so do not save it as a memory image fallback.
      let mediaUrl: string | null = mediaType === 'image'
        ? null
        : `/uploads/memories/${file.filename}`;
      let cloudinaryPublicId: string | null = null;
      
      // Only upload images to Cloudinary (videos stay local for now)
      if (mediaType === 'image') {
        try {
          // Get school info for organized folder structure
          const school = await storage.getSchool(schoolId);
          if (!school) {
            throw new Error('School not found');
          }
          
          // Generate organized folder path
          const folderPath = generateFolderPath(
            school.name,
            school.schoolCode,
            'memories',
            parseInt(year)
          );
          
          const cloudinaryResult = await uploadToCloudinary(
            uploadedFilePath,
            folderPath
          );
          mediaUrl = cloudinaryResult.secureUrl;
          cloudinaryPublicId = cloudinaryResult.publicId;
          // Clean up local file after successful upload
          await fs.unlink(uploadedFilePath);
        } catch (error) {
          console.error('Failed to upload memory to Cloudinary:', error);
          try {
            await fs.unlink(uploadedFilePath);
          } catch (cleanupError) {
            console.error('Failed to clean up temporary memory image:', cleanupError);
          }
          return res.status(503).json({
            message: 'Image storage is temporarily unavailable. Please try uploading again.'
          });
        }
      }
      
      // Create memory object
      const memoryData = {
        schoolId,
        title,
        description: description || null,
        imageUrl: mediaType === 'image' ? mediaUrl : null,
        cloudinaryPublicId,
        mediaType,
        eventDate,
        year: parseInt(year),
        category: category || null,
        tags: [],
        status: memoryStatus as 'pending' | 'approved',
        uploadedBy: uploaderName,
        userId: uploaderUserId
      };

      // Validate the data
      const validatedData = insertMemorySchema.parse(memoryData);
      
      // Create the memory
      const memory = await storage.createMemory(validatedData);
      
      // Create notification for school admin if memory is pending approval
      if (memoryStatus === 'pending') {
        const school = await storage.getSchool(schoolId);
        if (school?.adminUserId) {
          await storage.createNotification({
            userId: school.adminUserId,
            type: "memory_uploaded",
            title: "New Memory Pending Approval",
            message: `${uploaderName || 'A user'} uploaded a new memory: ${title}`,
            isRead: false,
            relatedId: memory.id,
          });
        }
      }
      
      // Return different messages based on status
      const responseMessage = memoryStatus === 'pending' 
        ? "Memory uploaded successfully! It's pending approval by the school."
        : "Memory uploaded and published successfully!";
      
      res.status(201).json({ ...memory, message: responseMessage });
    } catch (error) {
      console.error("Error creating memory:", error);
      res.status(500).json({ message: "Failed to create memory" });
    }
  });


  // Approve a pending memory (requires school admin authentication)
  app.patch("/api/memories/:memoryId/approve", async (req, res) => {
    try {
      const { memoryId } = req.params;
      const { approvedBy } = req.body;
      
      // Authentication check
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      
      const memory = await storage.getMemoryById(memoryId);
      if (!memory) {
        return res.status(404).json({ message: "Memory not found" });
      }
      if (!user || !(await hasSchoolManagementAccess(user, memory.schoolId))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }

      const updatedMemory = await storage.approveMemory(memoryId, approvedBy || userId);
      res.json(updatedMemory);
    } catch (error) {
      console.error("Error approving memory:", error);
      res.status(500).json({ message: "Failed to approve memory" });
    }
  });

  // Update memory title and category (requires school admin authentication)
  app.patch("/api/memories/:memoryId/title", async (req, res) => {
    try {
      const { memoryId } = req.params;
      const { title, category } = req.body;
      
      // Validate input
      if (!title || title.trim().length === 0) {
        return res.status(400).json({ message: "Title is required" });
      }
      
      // Authentication check
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      
      const memory = await storage.getMemoryById(memoryId);
      if (!memory) {
        return res.status(404).json({ message: "Memory not found" });
      }
      if (!user || !(await hasSchoolManagementAccess(user, memory.schoolId))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }

      const updatedMemory = await storage.updateMemoryTitle(memoryId, title.trim(), category);
      if (!updatedMemory) {
        return res.status(404).json({ message: "Memory not found" });
      }
      
      res.json(updatedMemory);
    } catch (error) {
      console.error("Error updating memory title:", error);
      res.status(500).json({ message: "Failed to update memory title" });
    }
  });

  // Delete a memory when requested by its uploader or owning school account
  app.delete("/api/memories/:memoryId", async (req, res) => {
    try {
      const { memoryId } = req.params;
      
      // Authentication check
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(403).json({ message: "Access denied" });
      }

      const memory = await storage.getMemoryById(memoryId);
      if (!memory) {
        return res.status(404).json({ message: "Memory not found" });
      }

      const isUploader = memory.userId === user.id;
      const isOwningSchool = !isPlatformSuperAdmin(user) && await hasSchoolManagementAccess(user, memory.schoolId);
      if (!isUploader && !isOwningSchool) {
        return res.status(403).json({ message: "Only the uploader or owning school can delete this memory" });
      }
      // Remove durable Cloudinary assets and any remaining local files.
      const fs = await import('fs');
      const path = await import('path');
      
      try {
        if (memory.cloudinaryPublicId) {
          await deleteFromCloudinary(memory.cloudinaryPublicId);
        } else if (memory.imageUrl && isLocalMemoryImageUrl(memory.imageUrl)) {
          const imagePath = path.default.join(__dirname, '../public', normalizeMemoryImageUrl(memory.imageUrl)!);
          if (fs.default.existsSync(imagePath)) {
            fs.default.unlinkSync(imagePath);
            console.log('Deleted image file: ' + imagePath);
          }
        }
        if (memory.videoUrl && isLocalMemoryImageUrl(memory.videoUrl)) {
          const videoPath = path.default.join(__dirname, '../public', normalizeMemoryImageUrl(memory.videoUrl)!);
          if (fs.default.existsSync(videoPath)) {
            fs.default.unlinkSync(videoPath);
            console.log('Deleted video file: ' + videoPath);
          }
        }
      } catch (fileError) {
        console.error("Error deleting memory assets:", fileError);
        // Continue with database deletion even if asset cleanup fails
      }

      await storage.deleteMemory(memoryId);
      res.json({ message: "Memory deleted successfully" });
    } catch (error) {
      console.error("Error deleting memory:", error);
      res.status(500).json({ message: "Failed to delete memory" });
    }
  });

  // Public upload link routes (requires school admin authentication)
  app.post("/api/public-upload-links", async (req, res) => {
    try {
      // Authentication check - require Authorization header
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7); // Remove 'Bearer ' prefix
      const user = await storage.getUser(userId);
      
      if (!user || typeof req.body.schoolId !== "string" ||
          !(await hasSchoolManagementAccess(user, req.body.schoolId))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }

      // Validate request body structure first
      const publicLinkData = {
        schoolId: req.body.schoolId,
        year: req.body.year ? parseInt(req.body.year) : undefined,
        category: req.body.category,
        validForHours: req.body.validForHours ? parseInt(req.body.validForHours) : undefined
      };

      // Basic validation
      if (!publicLinkData.schoolId || !publicLinkData.year || !publicLinkData.category || !publicLinkData.validForHours) {
        return res.status(400).json({ message: "Missing required fields" });
      }

      const allowedUploadCategories = ['graduation', 'sports', 'arts', 'field_trips', 'academic', 'others'];
      if (!allowedUploadCategories.includes(publicLinkData.category)) {
        return res.status(400).json({ message: "Invalid memory category" });
      }

      // Check for existing active links for the same school, year, and category
      const existingLinks = await storage.getPublicUploadLinksBySchoolAndYear(publicLinkData.schoolId, publicLinkData.year);
      const activeLink = existingLinks.find(link => 
        link.category === publicLinkData.category && 
        link.isActive && 
        new Date() < link.expiresAt
      );

      if (activeLink) {
        return res.status(409).json({ 
          message: `An active upload link for ${publicLinkData.category} already exists for ${publicLinkData.year}. Please wait for it to expire or deactivate it first.`,
          existingLink: {
            expiresAt: activeLink.expiresAt.toISOString(),
            category: activeLink.category,
            id: activeLink.id
          }
        });
      }

      // Calculate expiration date (max 48 hours)
      const maxHours = Math.min(publicLinkData.validForHours, 48);
      const expiresAt = new Date(Date.now() + (maxHours * 60 * 60 * 1000));

      const result = await storage.createPublicUploadLink({
        schoolId: publicLinkData.schoolId,
        year: publicLinkData.year,
        category: publicLinkData.category,
        expiresAt,
        createdBy: userId
      });

      // Notify every currently approved School Affiliation member of this school.
      // Do not filter by cohort year or relationship type: both current students
      // and alumni receive the upload-code notification. Legacy alumni verification
      // and badge records are not consulted.
      try {
        const school = await storage.getSchoolById(publicLinkData.schoolId);
        if (school?.organizationId) {
          const affiliations = await db.select({
            userId: organizationAffiliations.userId,
          }).from(organizationAffiliations).where(and(
            eq(organizationAffiliations.organizationId, school.organizationId),
            eq(organizationAffiliations.status, "active")
          ));

          const recipientIds = Array.from(new Set(affiliations.map((affiliation) => affiliation.userId)));

          if (recipientIds.length > 0) {
            await db.insert(notifications).values(recipientIds.map((recipientId) => ({
              userId: recipientId,
              type: "upload_code_created",
              title: `New memory upload code from ${school.name}`,
              message: `${school.name} has opened a ${publicLinkData.category.replace(/_/g, " ")} memory upload for the ${publicLinkData.year} cohort. Use the code below to contribute your memories.`,
              relatedId: result.id,
              link: `/?tab=memory_upload&code=${encodeURIComponent(result.linkCode)}`,
              uploadCode: result.linkCode,
              expiresAt,
            })));
          }
        } else {
          console.warn("Upload-code notifications skipped: school has no linked organization", {
            schoolId: publicLinkData.schoolId,
          });
        }
      } catch (notificationError) {
        // Link creation must still succeed if notification delivery has a problem.
        console.error("Failed to notify affiliated school members about upload code:", notificationError);
      }

      res.status(201).json({
        linkCode: result.linkCode,
        id: result.id,
        expiresAt: expiresAt.toISOString(),
        schoolId: publicLinkData.schoolId,
        year: publicLinkData.year,
        category: publicLinkData.category
      });
    } catch (error) {
      console.error("Error creating public upload link:", error);
      res.status(500).json({ message: "Failed to create upload link" });
    }
  });

  app.get("/api/public-upload-links/:code", async (req, res) => {
    try {
      const { code } = req.params;
      
      // Format code with dashes if it doesn't have them (16 chars becomes XXXX-XXXX-XXXX-XXXX)
      const formattedCode = code.length === 16 && !code.includes('-') 
        ? `${code.slice(0,4)}-${code.slice(4,8)}-${code.slice(8,12)}-${code.slice(12,16)}`
        : code;
      
      const link = await storage.getPublicUploadLinkByCode(formattedCode);
      
      if (!link) {
        return res.status(404).json({ message: "This code has expired or is invalid" });
      }

      // Check if still active
      if (!link.isActive) {
        return res.status(410).json({ message: "Upload link is no longer active" });
      }

      // Upload limits removed - uploads are unlimited until expiry

      const school = await storage.getSchoolById(link.schoolId);
      res.json({
        id: link.id,
        schoolId: link.schoolId,
        schoolName: school?.name || null,
        year: link.year,
        category: link.category,
        isValid: true
      });
    } catch (error) {
      console.error("Error validating upload link:", error);
      res.status(500).json({ message: "Failed to validate upload link" });
    }
  });

  // Get public upload links for a school and year
  app.get("/api/public-upload-links/school/:schoolId/:year", async (req, res) => {
    try {
      const { schoolId, year } = req.params;
      
      // Authentication check
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      
      if (!user || !(await hasSchoolManagementAccess(user, schoolId))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }

      const validYear = validateYear(year);
      if (validYear === null) {
        return res.status(400).json({ error: "Invalid or missing year parameter" });
      }
      
      const links = await storage.getPublicUploadLinksBySchoolAndYear(schoolId, validYear);
      res.json(links);
    } catch (error) {
      console.error("Error fetching public upload links:", error);
      res.status(500).json({ message: "Failed to fetch upload links" });
    }
  });

  // Toggle public upload link active status
  app.patch("/api/public-upload-links/:linkId/toggle", async (req, res) => {
    try {
      const { linkId } = req.params;
      const { isActive } = req.body;
      
      // Authentication check
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      
      const link = await storage.getPublicUploadLinkById(linkId);
      if (!link) {
        return res.status(404).json({ message: "Upload link not found" });
      }
      if (!user || !(await hasSchoolManagementAccess(user, link.schoolId))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }

      const updatedLink = await storage.updatePublicUploadLinkStatus(linkId, isActive);
      res.json(updatedLink);
    } catch (error) {
      console.error("Error updating upload link status:", error);
      res.status(500).json({ message: "Failed to update link status" });
    }
  });

  // Delete public upload link
  app.delete("/api/public-upload-links/:linkId", async (req, res) => {
    try {
      const { linkId } = req.params;
      
      // Authentication check
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      
      const link = await storage.getPublicUploadLinkById(linkId);
      if (!link) {
        return res.status(404).json({ message: "Upload link not found" });
      }
      if (!user || !(await hasSchoolManagementAccess(user, link.schoolId))) {
        return res.status(403).json({ message: "Organization administrator access required" });
      }

      // Delete associated notifications first
      const deletedNotifications = await storage.deleteUploadCodeNotifications(linkId);
      console.log(`Deleted ${deletedNotifications} upload code notifications for link ${linkId}`);

      const deleted = await storage.deletePublicUploadLink(linkId);
      if (!deleted) {
        return res.status(404).json({ message: "Upload link not found" });
      }

      res.json({ message: "Upload link deleted successfully" });
    } catch (error) {
      console.error("Error deleting upload link:", error);
      res.status(500).json({ message: "Failed to delete link" });
    }
  });

  // Direct organisation uploads use the same pending-memory moderation queue as upload-code submissions.
  app.get("/api/me/upload-organizations", requireAuth, async (req: any, res) => {
    try {
      const rows = await db.select({
        organizationId: organizations.id,
        organizationName: organizations.name,
        yearFounded: organizations.yearFounded,
        schoolId: schools.id,
        schoolName: schools.name,
        affiliationId: organizationAffiliations.id,
      }).from(organizationAffiliations)
        .innerJoin(organizations, eq(organizationAffiliations.organizationId, organizations.id))
        .innerJoin(schools, eq(schools.organizationId, organizations.id))
        .where(and(
          eq(organizationAffiliations.userId, req.user.id),
          eq(organizationAffiliations.status, "active"),
          eq(organizations.approvalStatus, "approved"),
          eq(schools.approvalStatus, "approved")
        ));
      const grouped = new Map<string, any>();
      for (const row of rows as any[]) {
        if (!grouped.has(row.organizationId)) grouped.set(row.organizationId, row);
      }
      res.setHeader("Cache-Control", "no-store");
      res.json({ organizations: Array.from(grouped.values()) });
    } catch (error) {
      console.error("Error loading upload organizations:", error);
      res.status(500).json({ message: "Could not load your affiliated organizations" });
    }
  });

  app.post("/api/organization-uploads/:organizationId", requireAuth, upload.single('memoryFile'), async (req: any, res) => {
    let uploadedFilePath: string | null = null;
    try {
      const { organizationId } = req.params;
      const { title, description, taggedUserIds } = req.body || {};
      const year = Number(req.body?.year);
      const category = req.body?.category;
      const file = req.file;
      const allowedCategories = ['graduation', 'sports', 'arts', 'field_trips', 'academic', 'others'];
      const [organization] = await db.select({ yearFounded: organizations.yearFounded })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      if (!file) return res.status(400).json({ message: "No file uploaded" });
      if (!organization) return res.status(404).json({ message: "Organization not found" });
      const minimumAcademicYear = Math.max(MIN_FOUNDING_YEAR, organization.yearFounded || MIN_FOUNDING_YEAR);
      if (!Number.isInteger(year) || year < minimumAcademicYear || year > CURRENT_YEAR) {
        return res.status(400).json({ message: `Choose an academic year between ${minimumAcademicYear} and ${CURRENT_YEAR}` });
      }
      if (!allowedCategories.includes(category)) {
        return res.status(400).json({ message: "Choose a valid memory category" });
      }

      const [affiliation] = await db.select({ id: organizationAffiliations.id })
        .from(organizationAffiliations)
        .where(and(
          eq(organizationAffiliations.organizationId, organizationId),
          eq(organizationAffiliations.userId, req.user.id),
          eq(organizationAffiliations.status, "active")
        )).limit(1);
      if (!affiliation) return res.status(403).json({ message: "An active school affiliation is required to upload here" });

      const [school] = await db.select().from(schools)
        .where(and(eq(schools.organizationId, organizationId), eq(schools.approvalStatus, "approved"))).limit(1);
      if (!school) return res.status(404).json({ message: "No approved school profile is linked to this organization" });

      const mediaType = file.mimetype.startsWith("video/") ? "video" : "image";
      uploadedFilePath = path.join(process.cwd(), "public/uploads/memories", file.filename);
      let mediaUrl: string | null = `/uploads/memories/${file.filename}`;
      let cloudinaryPublicId: string | null = null;
      if (mediaType === "image") {
        try {
          const folderPath = generateFolderPath(school.name, school.schoolCode, "memories", year);
          const cloudinaryResult = await uploadToCloudinary(uploadedFilePath, folderPath);
          mediaUrl = cloudinaryResult.secureUrl;
          cloudinaryPublicId = cloudinaryResult.publicId;
          await fs.unlink(uploadedFilePath);
          uploadedFilePath = null;
        } catch (error) {
          console.error("Failed to store organisation memory image:", error);
          if (uploadedFilePath) { try { await fs.unlink(uploadedFilePath); } catch {} uploadedFilePath = null; }
          return res.status(503).json({ message: "Image storage is temporarily unavailable. Please try again." });
        }
      }

      const memoryData = {
        schoolId: school.id,
        title: typeof title === "string" && title.trim() ? title.trim() : "Untitled",
        description: typeof description === "string" && description.trim() ? description.trim() : null,
        imageUrl: mediaType === "image" ? mediaUrl : null,
        cloudinaryPublicId,
        videoUrl: mediaType === "video" ? mediaUrl : null,
        mediaType,
        eventDate: String(year),
        year,
        category,
        tags: [],
        status: "pending" as const,
        uploadedBy: req.user.fullName?.trim() || [req.user.firstName, req.user.lastName].filter(Boolean).join(" "),
        userId: req.user.id,
        publicUploadLinkId: null,
      };
      const memory = await storage.createMemory(insertMemorySchema.parse(memoryData));

      if (taggedUserIds) {
        try {
          const ids: string[] = typeof taggedUserIds === "string" ? JSON.parse(taggedUserIds) : taggedUserIds;
          if (Array.isArray(ids) && ids.length) await storage.createPhotoTags(memory.id, ids);
        } catch (tagError) {
          console.error("Failed to save organisation upload photo tags:", tagError);
        }
      }

      const admin = await storage.getSchoolAdminUser(school.id);
      const managers = await db.select({ userId: organizationMemberships.userId })
        .from(organizationMemberships)
        .where(and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.status, "active"),
          sql`${organizationMemberships.role} in ('owner', 'admin')`
        ));
      const recipients = Array.from(new Set([admin?.id, ...managers.map((item: any) => item.userId)].filter(Boolean)));
      for (const userId of recipients) {
        await storage.createNotification({
          userId: userId as string,
          type: "memory_uploaded",
          title: "New Memory Pending Approval",
          message: `${memory.uploadedBy || "A user"} submitted a ${category.replace(/_/g, " ")} memory for ${year}. Review the submission in your memories dashboard.`,
          isRead: false,
          relatedId: memory.id,
        });
      }

      return res.status(201).json({
        id: memory.id,
        status: "pending",
        message: "Your submission has been sent to the school for approval."
      });
    } catch (error) {
      console.error("Error processing direct organisation upload:", error);
      return res.status(500).json({ message: "Failed to submit memory for school approval" });
    } finally {
      if (uploadedFilePath) { try { await fs.unlink(uploadedFilePath); } catch {} }
    }
  });

  app.post("/api/public-uploads/:code", upload.single('memoryFile'), async (req, res) => {
    try {
      const { code } = req.params;
      const file = req.file;
      
      if (!file) {
        return res.status(400).json({ message: "No file uploaded" });
      }

      const { title, description, uploadedBy, taggedUserIds } = req.body;

      // For signed-in viewers, use the account's saved name as the source of
      // truth instead of trusting a client-supplied uploader name.
      const authHeader = req.headers.authorization;
      let uploaderUser: any = null;
      if (authHeader?.startsWith("Bearer ")) {
        uploaderUser = await storage.getUserById(authHeader.substring(7));
        if (!uploaderUser) {
          return res.status(401).json({ message: "Invalid authentication" });
        }
      }
      const uploaderUserId: string | null = uploaderUser?.id ?? null;
      const uploaderName = uploaderUser?.fullName?.trim() ||
        (typeof uploadedBy === "string" ? uploadedBy.trim() : "");

      if (!uploaderName) {
        return res.status(400).json({ message: "Uploaded by name is required" });
      }
      
      // Validate the upload link
      // Format code with dashes if it doesn't have them (16 chars becomes XXXX-XXXX-XXXX-XXXX)
      const formattedCode = code.length === 16 && !code.includes('-') 
        ? `${code.slice(0,4)}-${code.slice(4,8)}-${code.slice(8,12)}-${code.slice(12,16)}`
        : code;
      const link = await storage.getPublicUploadLinkByCode(formattedCode);
      if (!link) {
        return res.status(404).json({ message: "This code has expired or is invalid" });
      }

      if (!link.isActive) {
        return res.status(410).json({ message: "Upload link is no longer active" });
      }


      // Images must use durable storage; local upload paths disappear after a restart or redeploy.
      const mediaType = file.mimetype.startsWith('video/') ? 'video' : 'image';
      const uploadedFilePath = path.join(process.cwd(), 'public/uploads/memories', file.filename);
      let mediaUrl: string | null = `/uploads/memories/${file.filename}`;
      let cloudinaryPublicId: string | null = null;

      if (mediaType === 'image') {
        try {
          const school = await storage.getSchool(link.schoolId);
          if (!school) {
            throw new Error('School not found');
          }

          const folderPath = generateFolderPath(
            school.name,
            school.schoolCode,
            'memories',
            link.year
          );
          const cloudinaryResult = await uploadToCloudinary(uploadedFilePath, folderPath);
          mediaUrl = cloudinaryResult.secureUrl;
          cloudinaryPublicId = cloudinaryResult.publicId;
          await fs.unlink(uploadedFilePath);
        } catch (error) {
          console.error('Failed to upload guest memory to Cloudinary:', error);
          try {
            await fs.unlink(uploadedFilePath);
          } catch (cleanupError) {
            console.error('Failed to clean up temporary guest memory image:', cleanupError);
          }
          return res.status(503).json({
            message: 'Image storage is temporarily unavailable. Please try uploading again.'
          });
        }
      }

      // Create memory with pending status for approval
      const memoryData = {
        schoolId: link.schoolId,
        title: title || 'Untitled',
        description: description || null,
        imageUrl: mediaType === 'image' ? mediaUrl : null,
        cloudinaryPublicId,
        videoUrl: mediaType === 'video' ? mediaUrl : null,
        mediaType,
        eventDate: link.year.toString(),
        year: link.year,
        category: link.category,
        tags: [],
        status: 'pending' as const,
        uploadedBy: uploaderName,
        userId: uploaderUserId,
        publicUploadLinkId: link.id
      };

      // Validate the data
      const validatedData = insertMemorySchema.parse(memoryData);
      
      // Create the memory
      const memory = await storage.createMemory(validatedData);

      // Save photo tags if any users were tagged
      if (taggedUserIds) {
        try {
          const ids: string[] = typeof taggedUserIds === 'string' ? JSON.parse(taggedUserIds) : taggedUserIds;
          if (ids.length > 0) {
            await storage.createPhotoTags(memory.id, ids);
          }
        } catch (e) {
          console.error("Failed to save photo tags:", e);
        }
      }

      // Create notification for school admin about new public upload
      const school = await storage.getSchool(link.schoolId);
      if (school?.adminUserId) {
        await storage.createNotification({
          userId: school.adminUserId,
          type: "memory_uploaded",
          title: "New Memory Pending Approval",
          message: `${uploadedBy || 'A guest'} uploaded a new memory via public link`,
          isRead: false,
          relatedId: memory.id,
        });
      }

      res.status(201).json({
        id: memory.id,
        message: "Photo/video uploaded successfully! It's pending approval by the school."
      });
    } catch (error) {
      console.error("Error processing public upload:", error);
      res.status(500).json({ message: "Failed to upload file" });
    }
  });

  // Legacy school/year purchase endpoints are retired. Yearbook workspace
  // availability is represented by yearbooks.is_initialized; paid publication
  // access is represented by publication_entitlements.
  app.get("/api/year-purchases/school/:schoolId", (_req, res) => {
    return res.status(410).json({ message: "Year purchase records have been retired. Use Yearbook workspace status instead." });
  });

  app.post("/api/year-purchases", (_req, res) => {
    return res.status(410).json({ message: "Year purchase records can no longer be created directly." });
  });

  app.patch("/api/year-purchases/:purchaseId", (_req, res) => {
    return res.status(410).json({ message: "Year purchase records can no longer be updated directly." });
  });

  // Viewer year purchase routes
  app.get("/api/viewer-year-purchases/:userId/:schoolId", requireAuth, async (req: any, res) => {
    try {
      const { userId, schoolId } = req.params;
      if (userId !== req.user.id) return res.status(403).json({ message: "You can only view your own purchases" });
      const purchases = await storage.getViewerYearPurchases(req.user.id, schoolId);
      res.json(purchases);
    } catch (error) {
      console.error("Error fetching viewer year purchases:", error);
      res.status(500).json({ message: "Failed to get viewer year purchases" });
    }
  });

  // Get all purchased yearbooks for a user (for Library feature)
  app.get("/api/library/:userId", requireAuth, async (req: any, res) => {
    try {
      const { userId } = req.params;
      if (userId !== req.user.id) return res.status(403).json({ message: "You can only view your own Library" });
      console.log(`📚 Library API called for userId: ${req.user.id}`);
      const purchases = await storage.getAllViewerYearPurchases(req.user.id);
      console.log(`📚 Found ${purchases.length} purchased yearbooks`);
      res.json(purchases);
    } catch (error) {
      console.error("Error fetching library yearbooks:", error);
      res.status(500).json({ message: "Failed to get library yearbooks" });
    }
  });


  // Free publications are viewable but cannot be claimed into Library.
  app.post("/api/library/yearbuks", requireAuth, (_req, res) => {
    return res.status(410).json({ message: "Free publications can be viewed while available, but cannot be claimed into Library." });
  });

  // Entitlements are created only by verified payment callbacks or atomic code redemption.
  // Browser clients must never be able to mint or promote a purchase record.
  app.post("/api/viewer-year-purchases", (_req, res) => {
    return res.status(410).json({ message: "Purchases can only be created after verified payment or valid code redemption." });
  });

  app.patch("/api/viewer-year-purchases/:purchaseId", (_req, res) => {
    return res.status(410).json({ message: "Purchase status can only be changed by verified payment processing." });
  });

  // Cart routes
  app.get("/api/cart/:userId", requireAuth, async (req: any, res) => {
    try {
      const { userId } = req.params;
      if (userId !== req.user.id) return res.status(403).json({ message: "You can only view your own cart" });
      await purgeUnavailablePublisherCarts();
      const userCartItems = await storage.getCartItems(req.user.id);
      const staleCartItemIds: string[] = [];

      for (const item of userCartItems) {
        if (item.itemType === "badge_slot") {
          staleCartItemIds.push(item.id);
          continue;
        }

        const publisher = await storage.getSchoolById(item.schoolId);
        if (!publisher || publisher.deletedAt || publisher.subaccountStatus !== "active" || !publisher.paystackSubaccountCode) {
          staleCartItemIds.push(item.id);
          continue;
        }

        if (item.itemType === "other") {
          const [book] = await db.select({ id: organizationBooks.id, yearbookId: organizationBooks.yearbookId })
            .from(organizationBooks)
            .where(and(
              eq(organizationBooks.id, item.organizationBookId || ""),
              eq(organizationBooks.schoolId, item.schoolId),
              eq(organizationBooks.bookType, "other"),
              eq(organizationBooks.status, "published"),
              eq(organizationBooks.isAvailableForSale, true),
              eq(organizationBooks.isActive, true),
            )).limit(1);
          if (!book?.yearbookId) {
            staleCartItemIds.push(item.id);
            continue;
          }
          const [linkedYearbook] = await db.select({ id: yearbooks.id, isPublished: yearbooks.isPublished, isFree: yearbooks.isFree })
            .from(yearbooks)
            .where(and(eq(yearbooks.id, book.yearbookId), eq(yearbooks.schoolId, item.schoolId), eq(yearbooks.isPublished, true)))
            .limit(1);
          if (!linkedYearbook || linkedYearbook.isFree) staleCartItemIds.push(item.id);
          continue;
        }

        const [yearbook] = await db.select({ id: yearbooks.id, isPublished: yearbooks.isPublished })
          .from(yearbooks)
          .where(and(
            eq(yearbooks.schoolId, item.schoolId),
            eq(yearbooks.year, Number(item.year)),
            eq(yearbooks.isPublished, true),
          )).limit(1);
        if (!yearbook) {
          staleCartItemIds.push(item.id);
          continue;
        }

        // A published traditional Yearbook does not depend on legacy
        // organizationBooks sale-toggle/status flags to remain purchasable.
      }

      if (staleCartItemIds.length > 0) {
        for (const cartItemId of staleCartItemIds) {
          await db.delete(cartItems).where(and(
            eq(cartItems.id, cartItemId),
            eq(cartItems.userId, req.user.id),
          ));
        }
      }

      const staleIds = new Set(staleCartItemIds);
      res.setHeader("Cache-Control", "no-store");
      res.json(userCartItems.filter(item => item.itemType !== "badge_slot" && !staleIds.has(item.id)));
    } catch (error) {
      console.error("Error fetching cart items:", error);
      res.status(500).json({ message: "Failed to get cart items" });
    }
  });

  app.post("/api/cart", requireAuth, async (req: any, res) => {
    try {
      const cartItemData = { ...req.body, userId: req.user.id };
      
      // Alumni badge slots are retired; only supported publication products can be added.
      if (cartItemData.itemType === "badge_slot") return res.status(400).json({ message: "Alumni badge slots are no longer available" });
      if (cartItemData.itemType === "other") {
        if (typeof cartItemData.organizationBookId !== "string") {
          return res.status(400).json({ message: "A publication ID is required" });
        }
        const [book] = await db.select().from(organizationBooks).where(and(
          eq(organizationBooks.id, cartItemData.organizationBookId),
          eq(organizationBooks.schoolId, cartItemData.schoolId),
          eq(organizationBooks.bookType, "other"),
          eq(organizationBooks.status, "published"),
          eq(organizationBooks.isAvailableForSale, true),
          eq(organizationBooks.isActive, true)
        )).limit(1);
        if (!book?.yearbookId) return res.status(404).json({ message: "Published Other publication not found or no longer available for sale" });
        const [linkedYearbook] = await db.select().from(yearbooks).where(and(
          eq(yearbooks.id, book.yearbookId),
          eq(yearbooks.schoolId, book.schoolId),
          eq(yearbooks.isPublished, true)
        )).limit(1);
        if (!linkedYearbook || linkedYearbook.isFree || !linkedYearbook.price) {
          return res.status(400).json({ message: "This publication is not available for purchase" });
        }
        const otherPrice = Number(linkedYearbook.price);
        if (!Number.isFinite(otherPrice) || otherPrice < 1000 || otherPrice > 250000) {
          return res.status(400).json({ message: "This publication must have a price between ₦1,000 and ₦250,000." });
        }
        const publisher = await storage.getSchoolById(book.schoolId);
        if (!isSubaccountPurchaseReady(publisher)) {
          await purgeSchoolCartItems(book.schoolId);
          return res.status(403).json({ message: "This organization cannot accept purchases right now. Its Paystack subaccount must be set up and activated." });
        }
        const [existingEntitlement] = await db.select({ id: publicationEntitlements.id })
          .from(publicationEntitlements)
          .where(and(
            eq(publicationEntitlements.userId, req.user.id),
            eq(publicationEntitlements.organizationBookId, book.id),
            sql`${publicationEntitlements.revokedAt} IS NULL`,
          )).limit(1);
        if (existingEntitlement) return res.status(409).json({ message: "You already own this publication." });
        cartItemData.price = linkedYearbook.price;
        cartItemData.year = book.publicationYear || linkedYearbook.year;
        const [existingOther] = await db.select({ id: cartItems.id }).from(cartItems).where(and(
          eq(cartItems.userId, req.user.id),
          eq(cartItems.organizationBookId, book.id)
        )).limit(1);
        if (existingOther) return res.status(409).json({ message: "Publication already in cart" });
      }
      // Validate the same availability rules used by cart retrieval so an item
      // cannot be added successfully and then immediately removed as stale.
      const school = await storage.getSchoolById(cartItemData.schoolId);
      if (!school || school.deletedAt) return res.status(404).json({ message: "Organization not found." });
      if (!isSubaccountPurchaseReady(school)) {
        await purgeSchoolCartItems(cartItemData.schoolId);
        return res.status(403).json({ message: "This organization cannot accept purchases right now. Its Paystack subaccount must be set up and activated." });
      }

      if (cartItemData.itemType !== "other") {
        const [targetYearbook] = await db.select({
          id: yearbooks.id,
          isPublished: yearbooks.isPublished,
        })
          .from(yearbooks)
          .where(and(
            eq(yearbooks.schoolId, cartItemData.schoolId),
            eq(yearbooks.year, Number(cartItemData.year)),
          )).limit(1);

        if (!targetYearbook || !targetYearbook.isPublished) {
          return res.status(404).json({ message: "This Yearbook is not published or is no longer available." });
        }

        // The published Yearbook is the source of truth; legacy publication
        // sale-toggle/status flags do not independently block its purchase.

        const existingItem = await storage.getCartItem(
          cartItemData.userId,
          cartItemData.schoolId,
          cartItemData.year
        );
        if (existingItem) {
          return res.status(409).json({ message: "Item already in cart" });
        }
      }
      
      const cartItem = await storage.addCartItem(cartItemData);
      res.status(201).json(cartItem);
    } catch (error) {
      console.error("Error adding item to cart:", error);
      res.status(500).json({ message: "Failed to add item to cart" });
    }
  });

  app.delete("/api/cart/:cartItemId", requireAuth, async (req: any, res) => {
    try {
      const { cartItemId } = req.params;
      const [ownedItem] = await db.select({ id: cartItems.id })
        .from(cartItems)
        .where(and(eq(cartItems.id, cartItemId), eq(cartItems.userId, req.user.id)))
        .limit(1);
      if (!ownedItem) return res.status(404).json({ message: "Cart item not found" });
      const success = await storage.removeCartItem(cartItemId);
      
      if (!success) {
        return res.status(404).json({ message: "Cart item not found" });
      }
      
      res.json({ message: "Item removed from cart" });
    } catch (error) {
      console.error("Error removing item from cart:", error);
      res.status(500).json({ message: "Failed to remove item from cart" });
    }
  });

  app.delete("/api/cart/clear/:userId", requireAuth, async (req: any, res) => {
    try {
      const { userId } = req.params;
      if (userId !== req.user.id) return res.status(403).json({ message: "You can only clear your own cart" });
      await storage.clearCart(req.user.id);
      res.json({ message: "Cart cleared" });
    } catch (error) {
      console.error("Error clearing cart:", error);
      res.status(500).json({ message: "Failed to clear cart" });
    }
  });

  // Public Books catalog: only published traditional Yearbooks and uploaded publications are discoverable.
  app.get("/api/schools/:schoolId/books/public", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const school = await storage.getSchoolById(schoolId);
      if (!school || school.deletedAt || school.approvalStatus !== "approved") {
        return res.status(404).json({ message: "Organization not found" });
      }
      if (!isSubaccountPurchaseReady(school)) return res.json([]);
      const rows = await db.select().from(organizationBooks).where(eq(organizationBooks.schoolId, schoolId));
      const linkedYearbookIds = [...new Set(rows
        .filter(book => (book.bookType === "yearbook" || book.bookType === "other") && book.yearbookId)
        .map(book => book.yearbookId as string))];
      const [linkedYearbooks, coverPages] = linkedYearbookIds.length
        ? await Promise.all([
            db.select().from(yearbooks).where(inArray(yearbooks.id, linkedYearbookIds)),
            db.select({
              yearbookId: yearbookPages.yearbookId,
              imageUrl: yearbookPages.imageUrl
            }).from(yearbookPages).where(and(
              inArray(yearbookPages.yearbookId, linkedYearbookIds),
              eq(yearbookPages.pageType, "front_cover")
            ))
          ])
        : [[], []];
      const yearbookById = new Map(linkedYearbooks.map(yearbook => [yearbook.id, yearbook]));
      const coverByYearbookId = new Map(coverPages.map(cover => [cover.yearbookId, cover.imageUrl]));

      const visible = rows.flatMap(book => {
        if (book.bookType === "yearbook" && book.yearbookId) {
          const yearbook = yearbookById.get(book.yearbookId);
          if (!yearbook?.isPublished) return [];
          return [{
            ...book,
            status: "published",
            yearbook: {
              id: yearbook.id,
              year: yearbook.year,
              frontCoverUrl: coverByYearbookId.get(yearbook.id) || yearbook.frontCoverUrl,
              isFree: yearbook.isFree,
              price: yearbook.price
            }
          }];
        }
        if (book.bookType === "yearbuk" && book.status === "published" && book.isActive !== false) {
          return [{ ...book, status: "published", publicUrl: `/yearbuk/${schoolId}/${book.id}` }];
        }
        if (book.bookType === "other" && book.yearbookId) {
          const yearbook = yearbookById.get(book.yearbookId);
          if (book.isActive === false || !yearbook?.isPublished || !book.isAvailableForSale) return [];
          return [{
            ...book,
            status: "published",
            publicUrl: `/yearbook/${schoolId}/${yearbook.year}?yearbookId=${encodeURIComponent(yearbook.id)}`,
            yearbook: {
              id: yearbook.id,
              year: yearbook.year,
              frontCoverUrl: coverByYearbookId.get(yearbook.id) || yearbook.frontCoverUrl,
              isFree: yearbook.isFree,
              price: yearbook.price
            }
          }];
        }
        return [];
      });
      res.json(visible);
    } catch (error) {
      console.error("Error fetching public Books catalog:", error);
      res.status(500).json({ message: "Could not load published Books" });
    }
  });

  // Organization Books catalog: organizations create independent publication slots.
  const OTHER_BOOK_CATEGORIES = ["magazine", "newsletter", "journal", "anniversary", "event", "special_edition", "custom"];

  app.patch("/api/schools/:schoolId/books/:bookId/sale-status", requireAuth, async (req: any, res) => {
    try {
      const { schoolId, bookId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) {
        return res.status(403).json({ message: "Book management access required" });
      }
      const [book] = await db.select().from(organizationBooks).where(and(
        eq(organizationBooks.id, bookId),
        eq(organizationBooks.schoolId, schoolId),
        inArray(organizationBooks.bookType, ["yearbook", "other"]),
        eq(organizationBooks.status, "published"),
      )).limit(1);
      if (!book) return res.status(404).json({ message: "Published publication not found" });
      if (typeof req.body?.isAvailableForSale !== "boolean") {
        return res.status(400).json({ message: "isAvailableForSale must be a boolean" });
      }
      if (req.body.isAvailableForSale) {
        const school = await storage.getSchoolById(schoolId);
        if (!school || school.deletedAt || school.subaccountStatus !== "active" ||
            !school.paystackSubaccountCode || !school.paystackSubaccountCode.startsWith("ACCT_")) {
          return res.status(403).json({ message: "An active Paystack subaccount is required before this publication can be offered for sale." });
        }
      }
      const [updated] = await db.update(organizationBooks).set({
        isAvailableForSale: req.body.isAvailableForSale,
        updatedAt: new Date(),
      }).where(eq(organizationBooks.id, bookId)).returning();
      res.json({ success: true, publication: updated });
    } catch (error) {
      console.error("Error updating publication sale availability:", error);
      res.status(500).json({ message: "Could not update sale availability" });
    }
  });

  app.get("/api/schools/:schoolId/books", requireAuth, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) {
        return res.status(403).json({ message: "Book management access required" });
      }
      const books = (await db.select().from(organizationBooks)
        .where(eq(organizationBooks.schoolId, schoolId)))
        .filter(book => book.bookType === "yearbook" || book.bookType === "yearbuk" || book.bookType === "other");
      const linkedYearbookIds = [...new Set(books
        .map(book => book.yearbookId)
        .filter((id): id is string => !!id))];
      const linkedYearbooks = linkedYearbookIds.length
        ? await db.select().from(yearbooks).where(inArray(yearbooks.id, linkedYearbookIds))
        : [];
      const yearbookById = new Map(linkedYearbooks.map(yearbook => [yearbook.id, yearbook]));
      const hydrated = books.map(book => {
        const yearbook = book.yearbookId ? yearbookById.get(book.yearbookId) : undefined;
        return {
          ...book,
          status: book.status === "deleted" ? "deleted" : (yearbook ? (yearbook.isPublished ? "published" : "draft") : book.status),
          yearbook: yearbook || null,
        };
      });
      res.json(hydrated);
    } catch (error) {
      console.error("Error fetching organization Books:", error);
      res.status(500).json({ message: "Could not load Books" });
    }
  });

  app.post("/api/schools/:schoolId/books", requireAuth, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) {
        return res.status(403).json({ message: "Book management access required" });
      }
      const school = await storage.getSchoolById(schoolId);
      if (!school || school.approvalStatus !== "approved" || school.deletedAt) {
        return res.status(404).json({ message: "Approved organization not found" });
      }

      const bookType = req.body?.bookType;
      if ((bookType === "yearbook" || bookType === "other") &&
          (!school.paystackSubaccountCode || school.subaccountStatus !== "active")) {
        return res.status(403).json({ message: "An active Paystack subaccount is required before creating Yearbooks or Others." });
      }
      const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
      const publicationYear = req.body?.publicationYear === "" || req.body?.publicationYear == null
        ? null : Number(req.body.publicationYear);
      const category = typeof req.body?.category === "string" ? req.body.category : null;
      const customCategory = typeof req.body?.customCategory === "string" ? req.body.customCategory.trim() : "";
      const uploadType = req.body?.uploadType;

      if (!["yearbook", "yearbuk", "other"].includes(bookType)) {
        return res.status(400).json({ message: "Choose a valid book type" });
      }
      if (!title || title.length > 180) {
        return res.status(400).json({ message: "Enter a title of 1–180 characters" });
      }
      if (publicationYear !== null && (!Number.isInteger(publicationYear) || publicationYear < 1800 || publicationYear > 2200)) {
        return res.status(400).json({ message: "Enter a valid publication year" });
      }
      if ((bookType === "yearbook" || bookType === "yearbuk" || bookType === "other") && publicationYear === null) {
        return res.status(400).json({ message: "A publication year is required" });
      }
      if (bookType === "other" && (!category || !OTHER_BOOK_CATEGORIES.includes(category))) {
        return res.status(400).json({ message: "Choose a publication category" });
      }
      if (bookType === "other" && category === "custom" && !customCategory) {
        return res.status(400).json({ message: "Enter your custom publication category" });
      }
      if ((bookType === "yearbook" || bookType === "other") && !["pdf", "image"].includes(uploadType)) {
        return res.status(400).json({ message: "Choose PDF or image upload type" });
      }


      let yearbookId: string | null = null;

      // Traditional Yearbooks and Other publications share the same page-based
      // upload and management workflow. The organization book keeps its own
      // category/type while this linked record powers the existing manager.
      if (bookType === "yearbook" || bookType === "other") {
        const [yearbook] = await db.insert(yearbooks).values({
          schoolId, year: publicationYear!, title,
          isPublished: false, isInitialized: false, uploadType,
        }).returning();
        yearbookId = yearbook.id;
      }

      const [book] = await db.insert(organizationBooks).values({
        schoolId, bookType, category: bookType === "other" ? category : null,
        customCategory: category === "custom" ? customCategory : null,
        title, publicationYear,
        yearbookId, status: "draft", isAvailableForSale: false, createdBy: req.user.id,
      }).returning();
      res.status(201).json({ ...book });
    } catch (error: any) {
      console.error("Error creating organization Book:", error);
      res.status(500).json({ message: "Could not create this book" });
    }
  });

  // Organization-wide reusable profile field templates.
  app.patch("/api/schools/:schoolId/profile-field-templates", requireAuth, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) {
        return res.status(403).json({ message: "Organization management access required" });
      }
      const [school] = await db.select({ organizationId: schools.organizationId }).from(schools).where(eq(schools.id, schoolId)).limit(1);
      if (!school?.organizationId) return res.status(400).json({ message: "This school is not linked to an organization account yet." });
      const templates = req.body?.templates;
      if (!Array.isArray(templates) || templates.length > 30) return res.status(400).json({ message: "Provide up to 30 profile templates." });
      const cleanTemplates = templates.map((template: any) => {
        if (!template || typeof template.id !== "string" || typeof template.name !== "string" || !template.name.trim() || template.name.length > 80 || !Array.isArray(template.fields) || template.fields.length < 1 || template.fields.length > 30) {
          throw new Error("Each template needs a name and no more than 30 fields.");
        }
        const fields = template.fields.map((field: any) => {
          if (!field || typeof field.id !== "string" || !field.id || typeof field.label !== "string" || !field.label.trim() || field.label.length > 80 || !["short-text", "long-text", "date"].includes(field.type)) {
            throw new Error("Each field needs a label and a supported field type.");
          }
          return { id: field.id, label: field.label.trim(), type: field.type, required: field.required === true };
        });
        if (new Set(fields.map((field: any) => field.id)).size !== fields.length || new Set(fields.map((field: any) => field.label.toLowerCase())).size !== fields.length) {
          throw new Error("Field names must be unique within a template.");
        }
        return { id: template.id, name: template.name.trim(), fields };
      });
      if (new Set(cleanTemplates.map((template: any) => template.id)).size !== cleanTemplates.length) {
        return res.status(400).json({ message: "Template identifiers must be unique." });
      }
      const [updated] = await db.update(organizations).set({ profileFieldTemplates: cleanTemplates }).where(eq(organizations.id, school.organizationId)).returning({ profileFieldTemplates: organizations.profileFieldTemplates });
      res.json({ templates: updated?.profileFieldTemplates || [] });
    } catch (error: any) {
      res.status(400).json({ message: error instanceof Error ? error.message : "Could not save profile templates." });
    }
  });

  // Students can update only their own answers on a published Yearbuk profile.
  app.patch("/api/schools/:schoolId/books/:bookId/profile-responses", requireAuth, async (req: any, res) => {
    try {
      const { schoolId, bookId } = req.params;
      if (!isRegularUserAccount(req.user)) return res.status(403).json({ message: "A personal User account is required." });
      const [school] = await db.select({ approvalStatus: schools.approvalStatus }).from(schools).where(eq(schools.id, schoolId)).limit(1);
      if (!school || school.approvalStatus !== "approved") return res.status(404).json({ message: "Yearbuk not found." });
      const [book] = await db.select().from(organizationBooks).where(and(
        eq(organizationBooks.id, bookId),
        eq(organizationBooks.schoolId, schoolId),
        eq(organizationBooks.bookType, "yearbuk"),
        eq(organizationBooks.status, "published"),
      )).limit(1);
      if (!book?.publishedContent || typeof book.publishedContent !== "object") return res.status(404).json({ message: "Published Yearbuk not found." });
      const profileNodeId = req.body?.profileNodeId;
      if (typeof profileNodeId !== "string" || !profileNodeId) return res.status(400).json({ message: "A profile selection is required." });
      const findProfile = (nodes: any[], inheritedSet: any = null): any => {
        for (const node of nodes || []) {
          const activeSet = node?.kind === "folder" && node?.folderType === "graduating-set" ? node : inheritedSet;
          if (activeSet && node?.id === profileNodeId && node?.kind === "user" && node?.sourceId === req.user.id) return { profile: node, graduatingSet: activeSet };
          const nested = findProfile(node?.children || [], activeSet);
          if (nested) return nested;
        }
        return null;
      };
      const match = findProfile((book.publishedContent as any).content || []);
      if (!match) return res.status(403).json({ message: "This account is not linked to a profile in this Graduating Set." });
      const profile = match.profile;
      const memberFields = Array.isArray(match.profile.profileFields) ? match.profile.profileFields : (Array.isArray(match.graduatingSet.profileFields) ? match.graduatingSet.profileFields : []);
      const allowedFields = new Map(memberFields.map((field: any) => [field.id, field]));
      const answers = req.body?.answers;
      if (!answers || typeof answers !== "object" || Array.isArray(answers)) return res.status(400).json({ message: "Profile answers are required." });
      const cleanAnswers: Record<string, string> = {};
      for (const [fieldId, value] of Object.entries(answers)) {
        const field: any = allowedFields.get(fieldId);
        if (!field || typeof value !== "string" || value.length > (field.type === "long-text" ? 5000 : 240)) {
          return res.status(400).json({ message: "One or more answers are invalid. Refresh the profile and try again." });
        }
        cleanAnswers[fieldId] = value.trim();
      }
      for (const field of Array.from(allowedFields.values()) as any[]) {
        if (field.required && !cleanAnswers[field.id]?.trim()) return res.status(400).json({ message: `Please complete “${field.label}”.` });
      }
      const current = book.profileResponses && typeof book.profileResponses === "object" ? book.profileResponses as Record<string, Record<string, string>> : {};
      const next = { ...current, [profile.id]: cleanAnswers };
      await db.update(organizationBooks).set({ profileResponses: next, updatedAt: new Date() }).where(and(
        eq(organizationBooks.id, bookId),
        eq(organizationBooks.schoolId, schoolId),
      ));
      res.json({ answers: cleanAnswers });
    } catch (error) {
      console.error("Error saving Yearbuk profile responses:", error);
      res.status(500).json({ message: "Could not save your profile answers." });
    }
  });

  // Organization editors enter and maintain each member's profile responses.
  app.patch("/api/schools/:schoolId/books/:bookId/profile-responses/organization", requireAuth, async (req: any, res) => {
    try {
      const { schoolId, bookId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) return res.status(403).json({ message: "Book management access required." });
      const [book] = await db.select().from(organizationBooks).where(and(eq(organizationBooks.id, bookId), eq(organizationBooks.schoolId, schoolId), eq(organizationBooks.bookType, "yearbuk"))).limit(1);
      if (!book) return res.status(404).json({ message: "Yearbuk not found." });
      const profileNodeId = req.body?.profileNodeId;
      const answers = req.body?.answers;
      if (typeof profileNodeId !== "string" || !profileNodeId || !answers || typeof answers !== "object" || Array.isArray(answers)) return res.status(400).json({ message: "A member profile and answers are required." });
      const document: any = book.builderContent || book.publishedContent;
      if (!document || typeof document !== "object") return res.status(400).json({ message: "Save the Yearbuk content before editing member answers." });
      const findProfile = (nodes: any[], inheritedSet: any = null): any => {
        for (const node of nodes || []) {
          const activeSet = node?.kind === "folder" && node?.folderType === "graduating-set" ? node : inheritedSet;
          if (node?.id === profileNodeId && node?.kind === "user" && activeSet) return { profile: node, graduatingSet: activeSet };
          const nested = findProfile(node?.children || [], activeSet);
          if (nested) return nested;
        }
        return null;
      };
      const match = findProfile(document.content || []);
      if (!match) return res.status(404).json({ message: "Member profile or Graduating Set not found." });
      const memberFields = Array.isArray(match.profile.profileFields) ? match.profile.profileFields : (Array.isArray(match.graduatingSet.profileFields) ? match.graduatingSet.profileFields : []);
      const allowedFields = new Map(memberFields.map((field: any) => [field.id, field]));
      const cleanAnswers: Record<string, string> = {};
      for (const [fieldId, value] of Object.entries(answers)) {
        const field: any = allowedFields.get(fieldId);
        if (!field || typeof value !== "string" || value.length > (field.type === "long-text" ? 5000 : 240)) return res.status(400).json({ message: "One or more profile answers are invalid. Refresh and try again." });
        cleanAnswers[fieldId] = value.trim();
      }
      const current = book.profileResponses && typeof book.profileResponses === "object" ? book.profileResponses as Record<string, Record<string, string>> : {};
      const next = { ...current, [profileNodeId]: cleanAnswers };
      await db.update(organizationBooks).set({ profileResponses: next, updatedAt: new Date() }).where(and(eq(organizationBooks.id, bookId), eq(organizationBooks.schoolId, schoolId)));
      res.json({ answers: cleanAnswers });
    } catch (error) {
      console.error("Error saving organization-entered Yearbuk profile:", error);
      res.status(500).json({ message: "Could not save this member's profile." });
    }
  });

  // Organization editors enter and maintain each member's profile responses.
  app.patch("/api/schools/:schoolId/books/:bookId/profile-responses/organization", requireAuth, async (req: any, res) => {
    try {
      const { schoolId, bookId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) return res.status(403).json({ message: "Book management access required." });
      const [book] = await db.select().from(organizationBooks).where(and(eq(organizationBooks.id, bookId), eq(organizationBooks.schoolId, schoolId), eq(organizationBooks.bookType, "yearbuk"))).limit(1);
      if (!book) return res.status(404).json({ message: "Yearbuk not found." });
      const profileNodeId = req.body?.profileNodeId;
      const answers = req.body?.answers;
      if (typeof profileNodeId !== "string" || !profileNodeId || !answers || typeof answers !== "object" || Array.isArray(answers)) return res.status(400).json({ message: "A member profile and answers are required." });
      const document: any = book.builderContent || book.publishedContent;
      if (!document || typeof document !== "object") return res.status(400).json({ message: "Save the Yearbuk content before editing member answers." });
      const findProfile = (nodes: any[], inheritedSet: any = null): any => {
        for (const node of nodes || []) {
          const activeSet = node?.kind === "folder" && node?.folderType === "graduating-set" ? node : inheritedSet;
          if (node?.id === profileNodeId && node?.kind === "user" && activeSet) return { profile: node, graduatingSet: activeSet };
          const nested = findProfile(node?.children || [], activeSet);
          if (nested) return nested;
        }
        return null;
      };
      const match = findProfile(document.content || []);
      if (!match) return res.status(404).json({ message: "Member profile or Graduating Set not found." });
      const memberFields = Array.isArray(match.profile.profileFields) ? match.profile.profileFields : (Array.isArray(match.graduatingSet.profileFields) ? match.graduatingSet.profileFields : []);
      const allowedFields = new Map(memberFields.map((field: any) => [field.id, field]));
      const cleanAnswers: Record<string, string> = {};
      for (const [fieldId, value] of Object.entries(answers)) {
        const field: any = allowedFields.get(fieldId);
        if (!field || typeof value !== "string" || value.length > (field.type === "long-text" ? 5000 : 240)) return res.status(400).json({ message: "One or more profile answers are invalid. Refresh and try again." });
        cleanAnswers[fieldId] = value.trim();
      }
      for (const field of Array.from(allowedFields.values()) as any[]) {
        if (field.required && !cleanAnswers[field.id]?.trim()) return res.status(400).json({ message: "Please complete “" + field.label + "”." });
      }
      const current = book.profileResponses && typeof book.profileResponses === "object" ? book.profileResponses as Record<string, Record<string, string>> : {};
      const next = { ...current, [profileNodeId]: cleanAnswers };
      await db.update(organizationBooks).set({ profileResponses: next, updatedAt: new Date() }).where(and(eq(organizationBooks.id, bookId), eq(organizationBooks.schoolId, schoolId)));
      res.json({ answers: cleanAnswers });
    } catch (error) {
      console.error("Error saving organization-entered Yearbuk profile:", error);
      res.status(500).json({ message: "Could not save this member's profile." });
    }
  });

  // Interactive Yearbuk workspaces are scoped to one organization publication.
  app.get("/api/schools/:schoolId/books/:bookId/builder", requireAuth, async (req: any, res) => {
    try {
      const { schoolId, bookId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) {
        return res.status(403).json({ message: "Book management access required" });
      }
      const [book] = await db.select().from(organizationBooks).where(and(
        eq(organizationBooks.id, bookId),
        eq(organizationBooks.schoolId, schoolId),
      )).limit(1);
      if (!book) return res.status(404).json({ message: "Book not found" });
      if (book.bookType !== "yearbuk") return res.status(400).json({ message: "This publication is not an interactive Yearbuk" });
      const [branding] = await db.select({
        organizationName: organizations.name,
        organizationLogo: organizations.logo,
        profileFieldTemplates: organizations.profileFieldTemplates,
        schoolName: schools.name,
        schoolLogo: schools.logo,
      })
        .from(schools)
        .leftJoin(organizations, eq(schools.organizationId, organizations.id))
        .where(eq(schools.id, schoolId))
        .limit(1);
      res.json({
        book,
        builderContent: book.builderContent || null,
        publishedContent: book.publishedContent || null,
        profileResponses: book.profileResponses || {},
        organization: branding ? {
          name: branding.organizationName || branding.schoolName,
          logo: branding.organizationLogo || branding.schoolLogo,
          profileFieldTemplates: branding.profileFieldTemplates || [],
        } : null,
      });
    } catch (error) {
      console.error("Error loading Yearbuk builder:", error);
      res.status(500).json({ message: "Could not load this Yearbuk" });
    }
  });

  app.patch("/api/schools/:schoolId/books/:bookId/builder", requireAuth, async (req: any, res) => {
    try {
      const { schoolId, bookId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) {
        return res.status(403).json({ message: "Book management access required" });
      }
      const [book] = await db.select().from(organizationBooks).where(and(
        eq(organizationBooks.id, bookId),
        eq(organizationBooks.schoolId, schoolId),
      )).limit(1);
      if (!book) return res.status(404).json({ message: "Book not found" });
      if (book.bookType !== "yearbuk") return res.status(400).json({ message: "This publication is not an interactive Yearbuk" });
      const builderContent = req.body?.builderContent;
      if (!builderContent || typeof builderContent !== "object" || Array.isArray(builderContent)) {
        return res.status(400).json({ message: "A valid builder document is required" });
      }
      const serialized = JSON.stringify(builderContent);
      if (serialized.length > 4 * 1024 * 1024) {
        return res.status(413).json({ message: "The builder document is too large. Upload images separately and try again." });
      }
      if (serialized.includes("data:image/")) {
        return res.status(400).json({ message: "Image data must be uploaded before saving. Choose the image again to upload it." });
      }
      const profileResponses = req.body?.profileResponses;
      if (profileResponses !== undefined && (!profileResponses || typeof profileResponses !== "object" || Array.isArray(profileResponses))) {
        return res.status(400).json({ message: "Profile responses must be a valid object." });
      }
      const [updated] = await db.update(organizationBooks).set({
        builderContent,
        ...(profileResponses !== undefined ? { profileResponses } : {}),
        updatedAt: new Date(),
      }).where(and(
        eq(organizationBooks.id, bookId),
        eq(organizationBooks.schoolId, schoolId),
      )).returning();
      res.json({ success: true, book: updated });
    } catch (error) {
      console.error("Error saving Yearbuk builder:", error);
      res.status(500).json({ message: "Could not save this Yearbuk" });
    }
  });

  // Public read endpoint for published interactive Yearbuks.
  app.get("/api/schools/:schoolId/books/:bookId/public", async (req, res) => {
    try {
      const { schoolId, bookId } = req.params;
      const [school] = await db.select().from(schools).where(eq(schools.id, schoolId)).limit(1);
      if (!school) return res.status(404).json({ message: "Yearbuk not found" });
      const [linkedOrganization] = school.organizationId
        ? await db.select({ approvalStatus: organizations.approvalStatus }).from(organizations).where(eq(organizations.id, school.organizationId)).limit(1)
        : [];
      if (school.approvalStatus !== "approved" && linkedOrganization?.approvalStatus !== "approved") {
        return res.status(404).json({ message: "Yearbuk not found" });
      }
      const [book] = await db.select().from(organizationBooks).where(and(
        eq(organizationBooks.id, bookId),
        eq(organizationBooks.schoolId, schoolId),
        eq(organizationBooks.bookType, "yearbuk"),
        eq(organizationBooks.status, "published"),
      )).limit(1);
      if (!book) return res.status(404).json({ message: "This Yearbuk has not been published or is no longer available" });
      const [branding] = await db.select({
        organizationName: organizations.name,
        organizationLogo: organizations.logo,
        schoolName: schools.name,
        schoolLogo: schools.logo,
      }).from(schools)
        .leftJoin(organizations, eq(schools.organizationId, organizations.id))
        .where(eq(schools.id, schoolId)).limit(1);
      const publishedResponses = (book.publishedContent as any)?.profileResponses;
      const allResponses = publishedResponses && typeof publishedResponses === "object"
        ? publishedResponses as Record<string, Record<string, string>>
        : book.profileResponses && typeof book.profileResponses === "object"
          ? book.profileResponses as Record<string, Record<string, string>>
          : {};
      const visibleProfileResponses: Record<string, Record<string, string>> = {};
      const collectVisibleResponses = (nodes: any[], inheritedSet: any = null) => {
        for (const node of nodes || []) {
          const activeSet = node?.kind === "folder" && node?.folderType === "graduating-set" ? node : inheritedSet;
          if (activeSet && node?.kind === "user" && node?.id && allResponses[node.id]) {
            const memberFields = Array.isArray(node.profileFields) ? node.profileFields : (Array.isArray(activeSet.profileFields) ? activeSet.profileFields : []);
            const allowedIds = new Set(memberFields.map((field: any) => field.id));
            const visibleAnswers = Object.fromEntries(Object.entries(allResponses[node.id]).filter(([fieldId]) => allowedIds.has(fieldId)));
            if (Object.keys(visibleAnswers).length) visibleProfileResponses[node.id] = visibleAnswers;
          }
          collectVisibleResponses(node?.children || [], activeSet);
        }
      };
      collectVisibleResponses((book.publishedContent as any)?.content || []);
      res.json({
        book: { id: book.id, title: book.title, publicationYear: book.publicationYear },
        builderContent: book.publishedContent || {},
        profileResponses: visibleProfileResponses,
        organization: branding ? { name: branding.organizationName || branding.schoolName, logo: branding.organizationLogo || branding.schoolLogo } : null,
      });
    } catch (error) {
      console.error("Error loading published Yearbuk:", error);
      res.status(500).json({ message: "Could not load this Yearbuk" });
    }
  });

  // Publish copies the current saved draft into a separate public snapshot.
  // Later draft saves never change the live version until Publish is run again.
  app.patch("/api/schools/:schoolId/books/:bookId/publish", requireAuth, async (req: any, res) => {
    try {
      const { schoolId, bookId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) {
        return res.status(403).json({ message: "Book management access required" });
      }
      const [book] = await db.select().from(organizationBooks).where(and(
        eq(organizationBooks.id, bookId),
        eq(organizationBooks.schoolId, schoolId),
        eq(organizationBooks.bookType, "yearbuk"),
      )).limit(1);
      if (!book) return res.status(404).json({ message: "Yearbuk not found" });
      const publish = req.body?.published === true;
      if (publish) {
        const document = book.builderContent;
        if (!document || typeof document !== "object" || Array.isArray(document)) {
          return res.status(400).json({ message: "Save your Yearbuk draft before publishing." });
        }
        if (!Array.isArray((document as any).content) || !Array.isArray((document as any).featuredSlides)) {
          return res.status(400).json({ message: "The saved Yearbuk draft is incomplete. Reopen the builder and save it again." });
        }
      }
      const [updated] = await db.update(organizationBooks).set({
        ...(publish ? { publishedContent: {
          ...((book.builderContent || {}) as Record<string, unknown>),
          profileResponses: book.profileResponses || {},
        } } : {}),
        status: publish ? "published" : "draft",
        updatedAt: new Date(),
      }).where(and(eq(organizationBooks.id, bookId), eq(organizationBooks.schoolId, schoolId))).returning();
      res.json({ success: true, published: publish, book: updated, publicUrl: publish ? "/yearbuk/" + schoolId + "/" + bookId : null });
    } catch (error) {
      console.error("Error updating Yearbuk publication status:", error);
      res.status(500).json({ message: "Could not update Yearbuk publication status" });
    }
  });

  app.post("/api/schools/:schoolId/books/:bookId/assets", requireAuth, upload.single("file"), async (req: any, res) => {
    try {
      const { schoolId, bookId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) {
        return res.status(403).json({ message: "Book management access required" });
      }
      const [book] = await db.select().from(organizationBooks).where(and(
        eq(organizationBooks.id, bookId),
        eq(organizationBooks.schoolId, schoolId),
      )).limit(1);
      if (!book || book.bookType !== "yearbuk") return res.status(404).json({ message: "Yearbuk not found" });
      if (!req.file || !req.file.mimetype.startsWith("image/")) {
        return res.status(400).json({ message: "Choose an image to upload" });
      }
      if (req.file.size > 10 * 1024 * 1024) {
        return res.status(413).json({ message: "Choose an image smaller than 10MB" });
      }
      try {
        const uploaded = await uploadToCloudinary(req.file.path, `yearbuk/organizations/${schoolId}/yearbuks/${bookId}`);
        res.status(201).json({ imageUrl: uploaded.secureUrl, publicId: uploaded.publicId });
      } finally {
        await fs.unlink(req.file.path).catch(() => undefined);
      }
    } catch (error) {
      console.error("Error uploading Yearbuk asset:", error);
      res.status(500).json({ message: "Could not upload this image" });
    }
  });

  // Upgrade older Other publication slots to the shared page-based manager on demand.
  app.post("/api/schools/:schoolId/books/:bookId/initialize-pages", requireAuth, async (req: any, res) => {
    try {
      const { schoolId, bookId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) {
        return res.status(403).json({ message: "Book management access required" });
      }
      const [book] = await db.select().from(organizationBooks).where(and(
        eq(organizationBooks.id, bookId),
        eq(organizationBooks.schoolId, schoolId),
        eq(organizationBooks.bookType, "other"),
      )).limit(1);
      if (!book) return res.status(404).json({ message: "Other publication not found" });
      if (book.status === "deleted") return res.status(410).json({ message: "This publication has been removed." });

      if (book.yearbookId) {
        const [linked] = await db.select({ id: yearbooks.id, year: yearbooks.year }).from(yearbooks).where(and(
          eq(yearbooks.id, book.yearbookId),
          eq(yearbooks.schoolId, schoolId),
        )).limit(1);
        if (linked) return res.json({ yearbookId: linked.id, publicationYear: linked.year });
      }

      const school = await storage.getSchoolById(schoolId);
      if (!school || school.approvalStatus !== "approved") return res.status(404).json({ message: "Approved organization not found" });
      const publicationYear = book.publicationYear || new Date().getFullYear();

      const result = await db.transaction(async (tx) => {
        const [yearbook] = await tx.insert(yearbooks).values({
          schoolId,
          year: publicationYear,
          title: book.title,
          isPublished: false,
          isInitialized: false,
        }).returning({ id: yearbooks.id, year: yearbooks.year });
        const [updated] = await tx.update(organizationBooks).set({
          yearbookId: yearbook.id,
          publicationYear,
          status: "draft",
          updatedAt: new Date(),
        }).where(and(
          eq(organizationBooks.id, book.id),
          eq(organizationBooks.schoolId, schoolId),
        )).returning();
        return { yearbookId: yearbook.id, publicationYear: yearbook.year, book: updated };
      });

      res.json(result);
    } catch (error) {
      console.error("Error initializing Other publication page manager:", error);
      res.status(500).json({ message: "Could not prepare this publication for page-based management" });
    }
  });

  // Publications are never deleted from the organization dashboard.
  // Deactivation changes publication availability without altering content or buyer entitlements.
  app.patch("/api/schools/:schoolId/books/:bookId/activation", requireAuth, async (req: any, res) => {
    try {
      const { schoolId, bookId } = req.params;
      if (typeof req.body?.isActive !== "boolean") {
        return res.status(400).json({ message: "Choose whether the publication should be active." });
      }
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) {
        return res.status(403).json({ message: "Book management access required" });
      }
      const [book] = await db.select().from(organizationBooks).where(and(
        eq(organizationBooks.id, bookId),
        eq(organizationBooks.schoolId, schoolId),
      )).limit(1);
      if (!book) {
        return res.status(404).json({ message: "Publication not found." });
      }
      // Older dashboard deletion actions could leave a soft-deleted status behind
      // even though the linked Yearbook and its pages still exist. Restore the
      // publication's real workflow status instead of treating it as missing.
      let restoredStatus = book.status;
      if (book.status === "deleted") {
        if (book.yearbookId) {
          const [linkedYearbook] = await db.select({ isPublished: yearbooks.isPublished })
            .from(yearbooks)
            .where(eq(yearbooks.id, book.yearbookId))
            .limit(1);
          restoredStatus = linkedYearbook?.isPublished ? "published" : "draft";
        } else if (book.bookType === "yearbuk") {
          restoredStatus = book.publishedContent ? "published" : "draft";
        } else {
          restoredStatus = book.fileUrl ? "ready" : "draft";
        }
      }
      const [updated] = await db.update(organizationBooks).set({
        isActive: req.body.isActive,
        status: restoredStatus,
        updatedAt: new Date(),
      }).where(eq(organizationBooks.id, book.id)).returning();
      return res.json({ success: true, book: updated });
    } catch (error: any) {
      console.error("Error updating organization publication activation:", error);
      return res.status(500).json({ message: "Could not update publication status." });
    }
  });

  app.post("/api/schools/:schoolId/books/:bookId/upload", requireAuth, upload.single("file"), async (req: any, res) => {
    try {
      const { schoolId, bookId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) {
        return res.status(403).json({ message: "Book management access required" });
      }
      const [book] = await db.select().from(organizationBooks).where(and(
        eq(organizationBooks.id, bookId),
        eq(organizationBooks.schoolId, schoolId),
      )).limit(1);
      if (!book) return res.status(404).json({ message: "Book not found" });
      if (book.bookType !== "other") return res.status(400).json({ message: "Only Other publications accept a file upload here" });
      if (book.status !== "draft") return res.status(403).json({ message: "Published or deleted publications cannot replace their original files." });
      if (!req.file) return res.status(400).json({ message: "Choose a file to upload" });

      const allowed = req.file.mimetype === "application/pdf" || req.file.mimetype.startsWith("image/");
      if (!allowed) return res.status(400).json({ message: "Upload a PDF, image, DOC or DOCX file" });

      try {
        const uploaded = await uploadToCloudinary(req.file.path, `yearbuk/organizations/${schoolId}/books`);
        const [updated] = await db.update(organizationBooks).set({
          fileUrl: uploaded.secureUrl,
          filePublicId: uploaded.publicId,
          fileName: req.file.originalname,
          mimeType: req.file.mimetype,
          status: "ready",
          updatedAt: new Date(),
        }).where(eq(organizationBooks.id, bookId)).returning();
        res.json(updated);
      } finally {
        await fs.unlink(req.file.path).catch(() => undefined);
      }
    } catch (error) {
      console.error("Error uploading organization publication:", error);
      res.status(500).json({ message: "Could not upload publication" });
    }
  });

  // Helper function to validate and parse year parameter
  const validateYear = (yearParam: string): number | null => {
    const year = parseInt(yearParam, 10);
    if (isNaN(year) || year < 1900 || year > 2100) {
      return null;
    }
    return year;
  };

  // Yearbook management routes
  // Get all yearbooks for a school (used by school dashboard)
  app.get("/api/yearbooks/:schoolId/all", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const yearbooks = await storage.getAllYearbooksForSchool(schoolId);
      res.json(yearbooks);
    } catch (error) {
      console.error("Error fetching all yearbooks:", error);
      res.status(500).json({ message: "Failed to get yearbooks" });
    }
  });

  // Get yearbook price history
  app.get("/api/yearbooks/:yearbookId/price-history", async (req, res) => {
    try {
      const { yearbookId } = req.params;
      const history = await storage.getYearbookPriceHistory(yearbookId);
      res.json(history);
    } catch (error) {
      console.error("Error fetching price history:", error);
      res.status(500).json({ message: "Failed to fetch price history" });
    }
  });

  // Management access is revoked for inactive organization publications.
  // Keep legacy Yearbooks manageable when no organization publication row exists.
  const isYearbookPublicationActive = async (yearbookId: string): Promise<boolean> => {
    const linkedPublications = await db.select({ isActive: organizationBooks.isActive })
      .from(organizationBooks)
      .where(and(
        eq(organizationBooks.yearbookId, yearbookId),
        eq(organizationBooks.bookType, "yearbook"),
      ));
    return linkedPublications.length === 0 || linkedPublications.some(publication => publication.isActive !== false);
  };

  app.get("/api/yearbooks/:schoolId/:year", async (req, res) => {
    try {
      const { schoolId, year } = req.params;
      
      const validYear = validateYear(year);
      if (validYear === null) {
        return res.status(400).json({ error: "Invalid or missing year parameter" });
      }
      
      const requestedYearbookId = typeof req.query.yearbookId === "string"
        ? req.query.yearbookId.trim()
        : "";
      const yearbook = requestedYearbookId
        ? await storage.getYearbookById(requestedYearbookId)
        : await storage.getYearbookBySchoolAndYear(schoolId, validYear);

      // Prefer the exact record from the list page, but verify it still belongs
      // to the requested school/year before returning any management data.
      if (!yearbook || yearbook.schoolId !== schoolId || Number(yearbook.year) !== validYear) {
        return res.status(404).json({ message: "Yearbook not found" });
      }

      // getYearbookById intentionally returns the base record. Hydrate related
      // data here when the stable-ID lookup is used.
      if (requestedYearbookId) {
        const [pages, tocItems] = await Promise.all([
          storage.getYearbookPages(yearbook.id),
          db.select().from(tableOfContents).where(eq(tableOfContents.yearbookId, yearbook.id))
        ]);
        Object.assign(yearbook, {
          pages: pages.sort((a, b) => a.pageNumber - b.pageNumber),
          tableOfContents: tocItems.sort((a, b) => a.pageNumber - b.pageNumber)
        });
      }
      
      // Resolve original and grid-sized signed URLs together. The client keeps
      // imageUrl for full-page preview and uses thumbnailUrl only in grids.
      // Only the globally validated bearer session may identify a viewer.
      // Never accept x-user-id or userId query parameters for access decisions.
      const user = await getYearbookImageSessionUser(req);
      // Organization managers and purchasers both receive protected
      // same-origin image endpoints; only the server resolves Cloudinary URLs.
      const hasManagementAccess = await hasSchoolManagementAccess(user, schoolId);
      if (hasManagementAccess && !(await isYearbookPublicationActive(yearbook.id))) {
        return res.status(403).json({ message: "This Yearbook is deactivated. Reactivate it from the organization dashboard to manage it." });
      }
      const hasContentAccess = hasManagementAccess ||
        await canAccessYearbook(user, schoolId, validYear, yearbook);
      const thumbnailTransformation = [
        { width: 400, crop: 'limit', quality: 'auto', fetch_format: 'auto' }
      ];
      const viewerTransformation = [
        { width: 1600, crop: 'limit', quality: 'auto', fetch_format: 'auto' }
      ];

      if ((yearbook as any).pages) {
        (yearbook as any).pages = (yearbook as any).pages.map((page: any) => {
          const isPublicCover = page.pageType === 'front_cover' || page.pageType === 'back_cover';

          if (!isPublicCover && !hasContentAccess) {
            return {
              ...page,
              imageUrl: null,
              viewerUrl: null,
              cloudinaryPublicId: null,
              thumbnailUrl: null
            };
          }

          if (page.pageType === "content" && hasContentAccess) {
            const protectedImageUrl = `/api/yearbook-page-image/${encodeURIComponent(page.id)}`;
            const hasCloudinaryAsset = Boolean(page.cloudinaryPublicId);
            // Cloudinary already supports short-lived signed delivery URLs.
            // Return those directly after the server-side entitlement check so
            // Render does not have to download and re-stream every page image.
            const viewerUrl = hasCloudinaryAsset
              ? getImageUrl(page.imageUrl, page.cloudinaryPublicId, user?.userType, viewerTransformation, page.pageType)
              : protectedImageUrl;
            return {
              ...page,
              imageUrl: hasManagementAccess
                ? (hasCloudinaryAsset
                    ? getImageUrl(page.imageUrl, page.cloudinaryPublicId, user?.userType, [], page.pageType)
                    : protectedImageUrl)
                : null,
              viewerUrl,
              viewerSrcSet: hasCloudinaryAsset
                ? getImageSrcSet(page.imageUrl, page.cloudinaryPublicId, user?.userType, page.pageType)
                : undefined,
              cloudinaryPublicId: null,
              thumbnailUrl: hasManagementAccess
                ? (hasCloudinaryAsset
                    ? getImageUrl(page.imageUrl, page.cloudinaryPublicId, user?.userType, thumbnailTransformation, page.pageType)
                    : `${protectedImageUrl}?variant=thumbnail`)
                : null
            };
          }

          return {
            ...page,
            imageUrl: getImageUrl(page.imageUrl, page.cloudinaryPublicId, user?.userType, [], page.pageType),
            viewerUrl: getImageUrl(
              page.imageUrl,
              page.cloudinaryPublicId,
              user?.userType,
              viewerTransformation,
              page.pageType
            ),
            viewerSrcSet: getImageSrcSet(
              page.imageUrl,
              page.cloudinaryPublicId,
              user?.userType,
              page.pageType
            ),
            ...(user ? {
              thumbnailUrl: getImageUrl(
                page.imageUrl,
                page.cloudinaryPublicId,
                user.userType,
                thumbnailTransformation,
                page.pageType
              )
            } : {})
          };
        });
      }
      
      // Native <img> requests cannot attach the app's Authorization header.
      // Bridge the already-validated bearer session into a narrowly-scoped,
      // HttpOnly cookie so protected page-image requests can authenticate.
      const authHeader = req.headers.authorization;
      const bearerToken = typeof authHeader === "string" && authHeader.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : "";
      const imageSessionClaims = bearerToken ? verifyAuthToken(bearerToken) : null;
      if (user && imageSessionClaims?.userId === user.id) {
        const remainingLifetimeMs = Math.max(
          0,
          (imageSessionClaims.expiresAt - Math.floor(Date.now() / 1000)) * 1000
        );
        if (remainingLifetimeMs > 0) {
          res.cookie("yearbook_image_session", bearerToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/api/yearbook-page-image",
            maxAge: remainingLifetimeMs,
          });
        }
      }

      res.json(yearbook);
    } catch (error) {
      console.error("Error fetching yearbook:", error);
      res.status(500).json({ message: "Failed to get yearbook" });
    }
  });

  // Deliver readable Yearbook interior pages only after checking the active account's
  // entitlement. The browser receives a same-origin image response, never the
  // underlying Cloudinary URL or a public local-file path.
  app.get("/api/yearbook-page-image/:pageId", async (req, res) => {
    try {
      const user = await getYearbookImageSessionUser(req);
      if (!user) {
        return res.status(401).json({ message: "Sign in to view this Yearbook page." });
      }

      const page = await storage.getYearbookPageById(req.params.pageId);
      if (!page || page.pageType !== "content" || page.status === "draft_deleted") {
        return res.status(404).json({ message: "Yearbook page not found." });
      }

      const yearbook = await storage.getYearbookById(page.yearbookId);
      if (!yearbook) {
        return res.status(404).json({ message: "Yearbook not found." });
      }

      const hasManagementAccess = await hasSchoolManagementAccess(user, yearbook.schoolId);
      if (!yearbook.isPublished && !hasManagementAccess) {
        return res.status(404).json({ message: "Published Yearbook not found." });
      }

      const hasFullAccess = hasManagementAccess || await canAccessYearbook(
        user,
        yearbook.schoolId,
        Number(yearbook.year),
        yearbook
      );

      // Preserve the configured free preview while requiring a current
      // entitlement for every other interior page.
      if (!hasFullAccess) {
        const pages = await storage.getYearbookPages(yearbook.id);
        const contentPages = pages
          .filter((candidate: any) => candidate.pageType === "content" && candidate.status !== "draft_deleted")
          .sort((a: any, b: any) => a.pageNumber - b.pageNumber);
        const previewCount = Math.max(1, Math.min(2, Number(yearbook.freePreviewPages ?? 2)));
        const isFreePreview = contentPages.slice(0, previewCount).some((candidate: any) => candidate.id === page.id);
        if (!isFreePreview) {
          return res.status(403).json({ message: "Purchase this Yearbook to view this page." });
        }
      }

      let sourceBuffer: Buffer;
      if (page.cloudinaryPublicId) {
        // This short-lived authenticated Cloudinary URL is used only server-side.
        const originUrl = generateSignedUrl(page.cloudinaryPublicId, {
          expirySeconds: 60,
          transformation: [{ width: 1600, crop: "limit", quality: 82 }],
          resourceType: "image",
        });
        let originResponse = await fetch(originUrl);

        // Older Yearbook assets may still use Cloudinary's public upload type.
        // Resolve those legacy URLs only server-side while the asset migration
        // is pending; never return the origin URL to the browser.
        if (!originResponse.ok && page.imageUrl) {
          try {
            const storedImageUrl = new URL(String(page.imageUrl));
            if (
              storedImageUrl.protocol === "https:" &&
              storedImageUrl.hostname === "res.cloudinary.com"
            ) {
              originResponse = await fetch(storedImageUrl.toString());
            }
          } catch {
            // Keep the authenticated-origin failure below.
          }
        }
        if (!originResponse.ok) {
          throw new Error(`Protected image origin returned ${originResponse.status}`);
        }
        sourceBuffer = Buffer.from(await originResponse.arrayBuffer());
      } else {
        const imageUrl = String(page.imageUrl || "").split("?")[0];
        const marker = "/yearbooks/";
        const markerIndex = imageUrl.lastIndexOf(marker);
        if (markerIndex < 0) {
          return res.status(404).json({ message: "Yearbook image not found." });
        }

        const relativePath = imageUrl.slice(markerIndex + marker.length);
        const pathParts = relativePath.split("/");
        const safePath = pathParts.length > 0 && pathParts.every((part) =>
          part !== "." && part !== ".." && /^[A-Za-z0-9._-]+$/.test(part)
        );
        if (!safePath) return res.status(403).json({ message: "Invalid Yearbook image path." });

        const uploadsDirectory = path.resolve(import.meta.dirname, "..", "public", "uploads", "yearbooks");
        const resolvedPath = path.resolve(uploadsDirectory, relativePath);
        if (!resolvedPath.startsWith(uploadsDirectory + path.sep) || !fsSync.existsSync(resolvedPath)) {
          return res.status(404).json({ message: "Yearbook image not found." });
        }
        sourceBuffer = await fs.readFile(resolvedPath);
      }

      // Normalize the delivered page without adding account-specific trace
      // codes or any access-code watermark.
      const isThumbnail = req.query.variant === "thumbnail";
      const imagePipeline = sharp(sourceBuffer)
        .rotate()
        .resize({ width: isThumbnail ? 400 : 1600, withoutEnlargement: true });

      const deliveredImage = await imagePipeline.jpeg({ quality: 82, mozjpeg: true }).toBuffer();
      res.setHeader("Cache-Control", "private, no-store, max-age=0, must-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.setHeader("Vary", "Authorization, Cookie");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Disposition", "inline; filename=\"yearbuk-page.jpg\"");
      res.type("image/jpeg").send(deliveredImage);
    } catch (error) {
      console.error("Error delivering protected Yearbook page:", error);
      res.status(500).json({ message: "Unable to load this Yearbook page." });
    }
  });

  // Serve a server-blurred derivative for legacy local-file pages in public previews.
  // The original local image is never returned to a non-purchaser.
  app.get("/api/yearbook-preview-blur/:pageId", async (req, res) => {
    try {
      const page = await storage.getYearbookPageById(req.params.pageId);
      if (!page || page.pageType !== "content") {
        return res.status(404).json({ message: "Preview page not found" });
      }

      const yearbook = await storage.getYearbookById(page.yearbookId);
      if (!yearbook || !yearbook.isPublished) {
        return res.status(404).json({ message: "Published Yearbook not found" });
      }

      // server/index.ts validates any supplied bearer token and rewrites it
      // to the internal user ID. Ignore caller-controlled identity headers and
      // query parameters; absent a validated session, this is an anonymous view.
      const authHeader = req.headers.authorization;
      const userId = typeof authHeader === "string" && authHeader.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : "";
      const user = userId ? await storage.getUserById(userId) : undefined;
      if (await canAccessYearbook(user, yearbook.schoolId, Number(yearbook.year), yearbook)) {
        return res.status(403).json({ message: "This page is available in the full Yearbook." });
      }

      const imageUrl = String(page.imageUrl || "").split("?")[0];
      if (imageUrl.includes("cloudinary.com")) {
        return res.status(404).json({ message: "Preview derivative unavailable" });
      }

      const yearbooksPathMarker = "/yearbooks/";
      const markerIndex = imageUrl.lastIndexOf(yearbooksPathMarker);
      if (markerIndex < 0) {
        return res.status(404).json({ message: "Preview image not found" });
      }

      const relativeImagePath = imageUrl.slice(markerIndex + yearbooksPathMarker.length);
      const pathParts = relativeImagePath.split("/");
      const isSafePath = pathParts.length > 0 && pathParts.every((part) =>
        part !== "." &&
        part !== ".." &&
        /^[A-Za-z0-9._-]+$/.test(part)
      );
      if (!isSafePath) {
        return res.status(403).json({ message: "Invalid preview image path" });
      }

      const uploadsDirectory = path.resolve(import.meta.dirname, "..", "public", "uploads", "yearbooks");
      const resolvedImagePath = path.resolve(uploadsDirectory, relativeImagePath);
      if (!resolvedImagePath.startsWith(uploadsDirectory + path.sep)) {
        return res.status(403).json({ message: "Preview image path is outside the uploads directory" });
      }
      if (!fsSync.existsSync(resolvedImagePath)) {
        return res.status(404).json({ message: "Preview image not found" });
      }

      const blurredImage = await getCachedBlurredYearbookPreview(page.id, resolvedImagePath);

      res.setHeader("Cache-Control", "private, max-age=3600");
      res.type("image/jpeg").send(blurredImage);
    } catch (error) {
      console.error("Error generating blurred Yearbook preview page:", error);
      res.status(500).json({ message: "Failed to generate preview image" });
    }
  });

  // Route for viewers to get only published yearbooks
  app.get("/api/published-yearbooks/:schoolId/:year", async (req, res) => {
    try {
      const { schoolId, year } = req.params;
      
      const validYear = validateYear(year);
      if (validYear === null) {
        return res.status(400).json({ error: "Invalid or missing year parameter" });
      }
      
      const requestedYearbookId = typeof req.query.yearbookId === "string" ? req.query.yearbookId : "";
      let yearbook;
      if (requestedYearbookId) {
        // Fetch by ID first, then hydrate the matching published record with its
        // pages and table of contents. getYearbookById returns metadata only.
        const yearbookRecord = await storage.getYearbookById(requestedYearbookId);
        if (
          yearbookRecord &&
          yearbookRecord.schoolId === schoolId &&
          Number(yearbookRecord.year) === validYear &&
          yearbookRecord.isPublished
        ) {
          const [pages, tocItems] = await Promise.all([
            storage.getYearbookPages(yearbookRecord.id),
            db.select().from(tableOfContents).where(eq(tableOfContents.yearbookId, yearbookRecord.id))
              .orderBy(tableOfContents.pageNumber)
          ]);
          yearbook = {
            ...yearbookRecord,
            pages,
            tableOfContents: tocItems
          };
        }
      } else {
        yearbook = await storage.getPublishedYearbook(schoolId, validYear);
      }
      if (yearbook && (yearbook.schoolId !== schoolId || Number(yearbook.year) !== validYear || !yearbook.isPublished)) {
        yearbook = undefined;
      }
      if (!yearbook) {
        return res.status(404).json({ message: "Published yearbook not found" });
      }
      
      // Resolve the signed application session. The Bearer token is not a raw user ID.
      // This same validated identity is used by the protected page-image endpoint.
      const user = await getYearbookImageSessionUser(req);

      // Published-reader images are loaded by native <img> elements, which
      // cannot attach the app's Bearer header. Bridge the validated session
      // into the same narrowly scoped HttpOnly cookie used by protected images.
      const authHeader = req.headers.authorization;
      const bearerToken = typeof authHeader === "string" && authHeader.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : "";
      const imageSessionClaims = bearerToken ? verifyAuthToken(bearerToken) : null;
      if (user && imageSessionClaims?.userId === user.id) {
        const remainingLifetimeMs = Math.max(
          0,
          (imageSessionClaims.expiresAt - Math.floor(Date.now() / 1000)) * 1000
        );
        if (remainingLifetimeMs > 0) {
          res.cookie("yearbook_image_session", bearerToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/api/yearbook-page-image",
            maxAge: remainingLifetimeMs,
          });
        }
      }

      // Keep the reader's access decision aligned with protected image delivery:
      // organization managers and legacy school owners must not be shown the purchase lock.
      const hasManagementAccess = await hasSchoolManagementAccess(user, schoolId);
      const hasContentAccess = hasManagementAccess ||
        await canAccessYearbook(user, schoolId, validYear, yearbook);

      // Temporary, non-sensitive diagnostics to verify which identity and
      // access decision the live published reader is actually using.
      console.info("[Yearbook reader access]", {
        yearbookId: yearbook.id,
        schoolId,
        year: validYear,
        userId: user?.id ?? null,
        userResolved: Boolean(user),
        hasManagementAccess,
        hasContentAccess,
      });

      const viewerTransformation = [
        { width: 1600, crop: 'limit', quality: 'auto', fetch_format: 'auto' }
      ];
      const blurTransformation = [
        { effect: 'blur:2000' },
        { width: 900, crop: 'limit', quality: 'auto', fetch_format: 'auto' }
      ];
      const orderedContentPages = ((yearbook as any).pages || [])
        .filter((page: any) => page.pageType === 'content' && page.status !== 'draft_deleted')
        .sort((a: any, b: any) => a.pageNumber - b.pageNumber);
      const freePreviewPages = Math.max(1, Math.min(2, Number(yearbook.freePreviewPages ?? 2)));
      const readablePreviewPageIds = new Set(
        orderedContentPages.slice(0, freePreviewPages).map((page: any) => page.id)
      );
      if ((yearbook as any).pages) {
        (yearbook as any).pages = (yearbook as any).pages.map((page: any) => {
          const isPublicCover = page.pageType === 'front_cover' || page.pageType === 'back_cover';
          const isReadablePreviewPage = page.pageType === 'content' && readablePreviewPageIds.has(page.id);
          const isBlurredPreviewPage = page.pageType === 'content' && !hasContentAccess && !isReadablePreviewPage;

          // Never send an original interior URL to a non-purchaser. The first
          // configured pages receive normal signed URLs; all remaining pages
          // receive only a server-generated, signed, heavily blurred derivative.
          if (!isPublicCover && !hasContentAccess && !isReadablePreviewPage) {
            if (!page.cloudinaryPublicId) {
              return {
                ...page,
                imageUrl: null,
                viewerUrl: `/api/yearbook-preview-blur/${encodeURIComponent(page.id)}`,
                viewerSrcSet: undefined,
                cloudinaryPublicId: null,
                isPreviewBlurred: true,
              };
            }
            return {
              ...page,
              imageUrl: null,
              viewerUrl: getImageUrl(page.imageUrl, page.cloudinaryPublicId, user?.userType, blurTransformation, page.pageType),
              viewerSrcSet: undefined,
              cloudinaryPublicId: null,
              isPreviewBlurred: true,
            };
          }

          if (page.pageType === "content" && hasContentAccess) {
            const protectedImageUrl = `/api/yearbook-page-image/${encodeURIComponent(page.id)}`;
            const hasCloudinaryAsset = Boolean(page.cloudinaryPublicId);
            // The entitlement check above authorizes this short-lived signed
            // Cloudinary URL. Delivering it directly avoids a fragile
            // Render-to-Cloudinary proxy hop for every page turn.
            return {
              ...page,
              imageUrl: null,
              viewerUrl: hasCloudinaryAsset
                ? getImageUrl(page.imageUrl, page.cloudinaryPublicId, user?.userType, viewerTransformation, page.pageType)
                : protectedImageUrl,
              viewerSrcSet: hasCloudinaryAsset
                ? getImageSrcSet(page.imageUrl, page.cloudinaryPublicId, user?.userType, page.pageType)
                : undefined,
              cloudinaryPublicId: null,
              isPreviewBlurred: false,
            };
          }

          return {
            ...page,
            imageUrl: getImageUrl(page.imageUrl, page.cloudinaryPublicId, user?.userType, [], page.pageType),
            viewerUrl: getImageUrl(
              page.imageUrl,
              page.cloudinaryPublicId,
              user?.userType,
              viewerTransformation,
              page.pageType
            ),
            viewerSrcSet: getImageSrcSet(
              page.imageUrl,
              page.cloudinaryPublicId,
              user?.userType,
              page.pageType
            ),
            isPreviewBlurred: false,
          };
        });
      }
      (yearbook as any).hasFullContentAccess = hasContentAccess;
      (yearbook as any).freePreviewPages = freePreviewPages;
      (yearbook as any).isPurchasePreview = !hasContentAccess && !yearbook.isFree && !BETA_VERSION;

      // Access responses are user-specific. Never let browser/proxy caches
      // reuse an anonymous or pre-purchase response for a signed-in purchaser.
      res.setHeader("Cache-Control", "private, no-store");
      res.json(yearbook);
    } catch (error) {
      console.error("Error fetching published yearbook:", error);
      res.status(500).json({ message: "Failed to get published yearbook" });
    }
  });

  // New efficient endpoint to get ALL published yearbooks for a school
  app.get("/api/published-yearbooks-list/:schoolId", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const publishedYearbooks = await storage.getAllPublishedYearbooks(schoolId);
      res.json(publishedYearbooks);
    } catch (error) {
      console.error("Error fetching all published yearbooks:", error);
      res.status(500).json({ message: "Failed to get published yearbooks" });
    }
  });

  app.post("/api/yearbooks", requireAuth, async (req: any, res) => {
    try {
      const { year, schoolId } = req.body;
      if (!schoolId) return res.status(400).json({ error: "School ID is required" });
      if (!Number.isInteger(year) || year < 1900 || year > 2100) {
        return res.status(400).json({ error: "Invalid or missing year parameter" });
      }
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) {
        return res.status(403).json({ error: "Organization management access required" });
      }
      const school = await storage.getSchool(schoolId);
      if (!school || school.deletedAt) return res.status(404).json({ error: "Organization not found" });
      if (school.subaccountStatus !== "active" || !school.paystackSubaccountCode) {
        return res.status(403).json({ error: "An active Paystack subaccount is required before creating a Yearbook." });
      }
      const existing = await storage.getYearbook(schoolId, year);
      if (existing) return res.status(200).json(existing);
      const yearbook = await storage.createYearbook({ ...req.body, schoolId, year });
      res.status(201).json(yearbook);
    } catch (error) {
      console.error("Error creating yearbook:", error);
      res.status(500).json({ message: "Failed to create yearbook" });
    }
  });

  app.patch("/api/yearbooks/:yearbookId/publish", requireAuth, async (req: any, res) => {
    try {
      const { yearbookId } = req.params;
      const yearbook = await storage.getYearbookById(yearbookId);
      if (!yearbook) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, yearbook.schoolId)) || !(await isYearbookPublicationActive(yearbook.id))) {
        return res.status(403).json({ message: "Only organization managers can publish this Yearbook" });
      }
      if (yearbook.isPublished) {
        return res.status(409).json({ message: "This publication has already been published and cannot be republished." });
      }
      if (req.body?.isPublished !== true) {
        return res.status(400).json({ message: "A publication cannot be unpublished after publishing." });
      }

      const [school] = await db.select().from(schools).where(eq(schools.id, yearbook.schoolId)).limit(1);
      if (!school || !school.paystackSubaccountCode || school.subaccountStatus !== "active") {
        return res.status(403).json({ message: "An active Paystack subaccount is required to publish this Yearbook." });
      }
      if (!yearbook.isFree) {
        const paidPrice = Number(yearbook.price);
        if (!Number.isFinite(paidPrice) || paidPrice < 1000 || paidPrice > 250000) {
          return res.status(400).json({ message: "Set a publication price between ₦1,000 and ₦250,000 before publishing." });
        }
        const [activeAgreement] = await db.select().from(publisherAgreementVersions)
          .where(eq(publisherAgreementVersions.isActive, true)).limit(1);
        if (!activeAgreement) {
          return res.status(503).json({ code: "PUBLISHER_AGREEMENT_UNAVAILABLE", message: "The Publisher Agreement has not been configured yet. Paid publishing is temporarily unavailable." });
        }
        const [acceptance] = await db.select({ id: publisherAgreementAcceptances.id })
          .from(publisherAgreementAcceptances)
          .where(and(
            eq(publisherAgreementAcceptances.schoolId, yearbook.schoolId),
            eq(publisherAgreementAcceptances.agreementVersionId, activeAgreement.id),
          )).limit(1);
        if (!acceptance) {
          return res.status(409).json({ code: "PUBLISHER_AGREEMENT_REQUIRED", agreementVersion: activeAgreement.version, message: "The organization must accept the current Publisher Agreement before publishing a paid Yearbook." });
        }
      }

      const [book] = await db.select().from(organizationBooks).where(and(
        eq(organizationBooks.yearbookId, yearbookId),
        eq(organizationBooks.schoolId, yearbook.schoolId),
        inArray(organizationBooks.bookType, ["yearbook", "other"]),
        eq(organizationBooks.status, "draft"),
      )).limit(1);
      if (!book) return res.status(404).json({ message: "Publication record not found." });

      const pages = await storage.getYearbookPages(yearbookId);
      const contentPages = pages.filter(page => page.pageType === "content" && page.status !== "draft_deleted");
      const hasFrontCover = pages.some(page => page.pageType === "front_cover" && page.status !== "draft_deleted");
      const hasBackCover = pages.some(page => page.pageType === "back_cover" && page.status !== "draft_deleted");
      if (!contentPages.length || !hasFrontCover || !hasBackCover) {
        return res.status(400).json({ message: "Add your content pages, front cover and back cover before publishing." });
      }

      // Publish once: pages are promoted from draft and the publication is
      // permanently locked against content edits. Reordering and TOC edits stay allowed.
      const yearbookUpdated = await storage.updateYearbookPublishStatus(yearbookId, true);
      if (!yearbookUpdated) throw new Error("Could not publish the Yearbook.");
      const [bookUpdated] = await db.update(organizationBooks).set({
        status: "published",
        isAvailableForSale: true,
        updatedAt: new Date(),
      }).where(eq(organizationBooks.id, book.id)).returning();
      res.json({ ...yearbookUpdated, publication: bookUpdated });
    } catch (error) {
      console.error("Error publishing Yearbook:", error);
      res.status(500).json({ message: "Failed to publish Yearbook" });
    }
  });

  // Draft management routes
  app.post("/api/yearbooks/:yearbookId/publish-drafts", requireAuth, async (req: any, res) => {
    try {
      const { yearbookId } = req.params;
      const target = await storage.getYearbookById(yearbookId);
      if (!target) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, target.schoolId)) || !(await isYearbookPublicationActive(target.id))) return res.status(403).json({ message: "Book management access required" });
      if (target.isPublished) return res.status(403).json({ message: "Published pages are locked and cannot be edited." });
      const result = await storage.publishDrafts(yearbookId);
      if (!result.success) {
        return res.status(400).json({ message: result.message });
      }
      res.json({ message: result.message, success: true });
    } catch (error) {
      console.error("Error publishing drafts:", error);
      res.status(500).json({ message: "Failed to publish drafts" });
    }
  });

  app.post("/api/yearbooks/:yearbookId/discard-drafts", requireAuth, async (req: any, res) => {
    try {
      const { yearbookId } = req.params;
      const target = await storage.getYearbookById(yearbookId);
      if (!target) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, target.schoolId)) || !(await isYearbookPublicationActive(target.id))) return res.status(403).json({ message: "Book management access required" });
      if (target.isPublished) return res.status(403).json({ message: "Published pages cannot be discarded or replaced." });
      const result = await storage.discardDrafts(yearbookId);
      if (!result.success) {
        return res.status(400).json({ message: result.message });
      }
      res.json({ message: result.message, success: true });
    } catch (error) {
      console.error("Error discarding drafts:", error);
      res.status(500).json({ message: "Failed to discard drafts" });
    }
  });

  app.patch("/api/yearbooks/:yearbookId/auto-save", requireAuth, async (req: any, res) => {
    try {
      const { yearbookId } = req.params;
      const target = await storage.getYearbookById(yearbookId);
      if (!target) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, target.schoolId)) || !(await isYearbookPublicationActive(target.id))) return res.status(403).json({ message: "Book management access required" });

      // Draft yearbooks retain their existing timestamp-only auto-save behavior.
      // Published yearbooks accept a single debounced batch of live, permitted edits.
      if (!target.isPublished) {
        const yearbook = await storage.updateDraftTimestamp(yearbookId, req.body?.isAutoSave !== false);
        if (!yearbook) return res.status(404).json({ message: "Yearbook not found" });
        return res.json(yearbook);
      }

      const pageOrder = req.body?.pageOrder ?? [];
      const tocOperations = req.body?.tocOperations ?? [];
      const requestedPrice = req.body?.price;

      if (!Array.isArray(pageOrder) || pageOrder.length > 500 ||
          pageOrder.some((item: any) => !item || typeof item.pageId !== "string" ||
            !item.pageId || !Number.isInteger(item.pageNumber) || item.pageNumber < 1) ||
          new Set(pageOrder.map((item: any) => item.pageId)).size !== pageOrder.length ||
          new Set(pageOrder.map((item: any) => item.pageNumber)).size !== pageOrder.length) {
        return res.status(400).json({ message: "Invalid page order changes." });
      }

      if (!Array.isArray(tocOperations) || tocOperations.length > 200) {
        return res.status(400).json({ message: "Invalid table of contents changes." });
      }

      const tempIds = new Set<string>();
      for (const operation of tocOperations) {
        if (!operation || !["create", "update", "delete"].includes(operation.type)) {
          return res.status(400).json({ message: "Invalid table of contents operation." });
        }
        if (operation.type === "create") {
          if (typeof operation.tempId !== "string" || !operation.tempId ||
              tempIds.has(operation.tempId) || typeof operation.title !== "string" ||
              !operation.title.trim() || !Number.isInteger(operation.pageNumber) || operation.pageNumber < 1) {
            return res.status(400).json({ message: "Invalid new table of contents item." });
          }
          tempIds.add(operation.tempId);
        } else if (typeof operation.id !== "string" || !operation.id) {
          return res.status(400).json({ message: "Invalid table of contents item." });
        } else if (operation.type === "update" &&
          ((operation.title !== undefined && (typeof operation.title !== "string" || !operation.title.trim())) ||
           (operation.pageNumber !== undefined && (!Number.isInteger(operation.pageNumber) || operation.pageNumber < 1)) ||
           (operation.title === undefined && operation.pageNumber === undefined))) {
          return res.status(400).json({ message: "Invalid table of contents update." });
        }
      }

      const priceNum = requestedPrice === undefined ? null : Number(requestedPrice);
      if (requestedPrice !== undefined &&
          (!Number.isFinite(priceNum) || priceNum! < 1000 || priceNum! > 250000)) {
        return res.status(400).json({ message: "Price must be between ₦1,000 and ₦250,000." });
      }

      const pageIds = pageOrder.map((item: any) => item.pageId);
      const tocIds = tocOperations
        .filter((operation: any) => operation.type !== "create")
        .map((operation: any) => operation.id);

      const [existingPages, existingToc] = await Promise.all([
        pageIds.length ? db.select({ id: yearbookPages.id, pageType: yearbookPages.pageType })
          .from(yearbookPages).where(and(eq(yearbookPages.yearbookId, yearbookId), inArray(yearbookPages.id, pageIds))) : [],
        tocIds.length ? db.select({ id: tableOfContents.id })
          .from(tableOfContents).where(and(eq(tableOfContents.yearbookId, yearbookId), inArray(tableOfContents.id, tocIds))) : [],
      ]);

      if (existingPages.length !== pageOrder.length || existingPages.some(page => page.pageType !== "content")) {
        return res.status(400).json({ message: "One or more pages cannot be reordered." });
      }
      if (existingToc.length !== tocIds.length || new Set(tocIds).size !== tocIds.length) {
        return res.status(400).json({ message: "One or more table of contents items no longer exist." });
      }

      const result = await db.transaction(async (tx) => {
        if (pageOrder.length) {
          for (const item of pageOrder) {
            await tx.update(yearbookPages).set({ pageNumber: item.pageNumber })
              .where(and(eq(yearbookPages.id, item.pageId), eq(yearbookPages.yearbookId, yearbookId)));
          }
        }

        const createdTOC: Array<{ tempId: string; item: any }> = [];
        for (const operation of tocOperations) {
          if (operation.type === "create") {
            const [item] = await tx.insert(tableOfContents).values({
              yearbookId,
              title: operation.title.trim(),
              pageNumber: operation.pageNumber,
              description: null,
            }).returning();
            createdTOC.push({ tempId: operation.tempId, item });
          } else if (operation.type === "update") {
            const updates: any = {};
            if (operation.title !== undefined) updates.title = operation.title.trim();
            if (operation.pageNumber !== undefined) updates.pageNumber = operation.pageNumber;
            await tx.update(tableOfContents).set(updates)
              .where(and(eq(tableOfContents.id, operation.id), eq(tableOfContents.yearbookId, yearbookId)));
          } else {
            await tx.delete(tableOfContents)
              .where(and(eq(tableOfContents.id, operation.id), eq(tableOfContents.yearbookId, yearbookId)));
          }
        }

        let updatedPrice: string | null = null;
        if (priceNum !== null && Number(target.price || 0) !== priceNum) {
          updatedPrice = priceNum!.toFixed(2);
          await tx.update(yearbooks).set({ price: updatedPrice }).where(eq(yearbooks.id, yearbookId));
          await tx.insert(yearbookPriceHistory).values({
            yearbookId,
            oldPrice: target.price || "0.00",
            newPrice: updatedPrice,
            changedBy: req.user.id,
          });
        }

        return { createdTOC, updatedPrice };
      });

      return res.json({ success: true, ...result, savedAt: new Date().toISOString() });
    } catch (error: any) {
      console.error("Error saving published Yearbook changes:", error);
      return res.status(500).json({ message: "Failed to save Yearbook changes. Your edits are still available to retry." });
    }
  });

  app.post("/api/yearbooks/:yearbookId/upload-page", requireAuth, upload.single('file'), async (req: any, res) => {
    try {
      const { yearbookId } = req.params;
      const target = await storage.getYearbookById(yearbookId);
      if (!target) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, target.schoolId)) || !(await isYearbookPublicationActive(target.id))) return res.status(403).json({ message: "Book management access required" });
      if (target.isPublished) return res.status(403).json({ message: "This publication is locked after publishing. Pages and covers cannot be changed." });
      const { pageType, title, pageNumber: customPageNumber } = req.body;
      
      if (!req.file) {
        return res.status(400).json({ message: "No file uploaded" });
      }
      
      // For covers, delete existing cover first to enable replacement
      if (pageType === "front_cover" || pageType === "back_cover") {
        const existingPages = await storage.getYearbookPages(yearbookId);
        const existingCover = existingPages.find(p => p.pageType === pageType);
        if (existingCover) {
          // Delete from Cloudinary if publicId exists
          if (existingCover.cloudinaryPublicId) {
            await deleteFromCloudinary(existingCover.cloudinaryPublicId);
          }
          // Also delete local file if it exists (backward compatibility)
          if (!existingCover.imageUrl.includes('cloudinary.com')) {
            const oldImagePath = path.join(process.cwd(), 'public', existingCover.imageUrl);
            try {
              await fs.unlink(oldImagePath);
            } catch (error) {
              console.warn('Could not delete old cover image:', oldImagePath, error);
            }
          }
          
          await storage.deleteYearbookPage(existingCover.id);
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

        // Track extracted assets so a later database failure cannot orphan them.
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

          // Commit page rows, draft covers and the draft flag together. A database
          // failure must not leave a half-created PDF upload behind.
          const createdPages = await db.transaction(async (tx) => {
            const insertedPages = await tx.insert(yearbookPages).values(pageRecords).returning();

            if (pageType === "content" && insertedPages.length >= 2) {
              const frontCover = insertedPages[0];
              const backCover = insertedPages[insertedPages.length - 1];
              await tx.update(yearbooks)
                .set({
                  draftFrontCoverUrl: frontCover.imageUrl,
                  draftBackCoverUrl: backCover.imageUrl,
                  hasUnsavedDrafts: true
                })
                .where(eq(yearbooks.id, yearbookId));
            } else {
              await tx.update(yearbooks)
                .set({ hasUnsavedDrafts: true })
                .where(eq(yearbooks.id, yearbookId));
            }

            return insertedPages;
          });
          pageRecordsCreated = true;

          if (pageType === "content" && createdPages.length >= 2) {
            console.log(`Auto-assigned DRAFT covers: front=${createdPages[0].imageUrl}, back=${createdPages[createdPages.length - 1].imageUrl}`);
          }

          // Local cleanup is best-effort. It must never turn a successful
          // database commit into a misleading failed-upload response.
          await fs.unlink(uploadedPdfPath).catch((cleanupError) => {
            console.warn('Could not remove processed local PDF:', cleanupError);
          });
          
          const responsePages = createdPages.map((createdPage: any) => {
            if (createdPage.pageType !== "content") return createdPage;
            const protectedImageUrl = `/api/yearbook-page-image/${encodeURIComponent(createdPage.id)}`;
            return {
              ...createdPage,
              imageUrl: protectedImageUrl,
              viewerUrl: protectedImageUrl,
              thumbnailUrl: `${protectedImageUrl}?variant=thumbnail`,
              cloudinaryPublicId: null,
            };
          });

          res.status(201).json({ 
            message: `PDF processed successfully via Cloudinary. Created ${createdPages.length} page(s).`,
            pages: responsePages,
            pagesCreated: createdPages.length,
            isPDFProcessed: true,
            coversAutoAssigned: pageType === "content" && createdPages.length >= 2,
            pdfUploadBatchId
          });
          
        } catch (error: any) {
          // If page rows were not committed, remove the Cloudinary assets created
          // for this PDF. If rows exist, preserve their images for consistency.
          if (!pageRecordsCreated && uploadedPdfPages.length > 0) {
            const cleanupResults = await Promise.allSettled(
              uploadedPdfPages.map(page => deleteFromCloudinary(page.publicId, "image"))
            );
            const failedCleanups = cleanupResults.filter(
              result => result.status === "rejected" || result.value === false
            ).length;
            if (failedCleanups > 0) {
              console.warn(`⚠️ ${failedCleanups} PDF page asset(s) could not be deleted immediately; persistent cleanup queue will retry them.`);
            }
          }

          console.error('PDF processing error:', error);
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
        // Handle regular image upload using Cloudinary
        const uploadedImagePath = path.join(process.cwd(), 'public/uploads/yearbooks', req.file.filename);
        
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
          
          // Resize and recompress every uploaded page before it reaches Cloudinary.
          // Keep the original aspect ratio and never enlarge smaller source images.
          const optimizedImagePath = path.join(
            path.dirname(uploadedImagePath),
            `${path.parse(req.file.filename).name}-optimized.jpg`
          );
          await sharp(uploadedImagePath)
            .rotate()
            .flatten({ background: "#ffffff" })
            .resize({
              width: 1800,
              height: 2400,
              fit: "inside",
              withoutEnlargement: true
            })
            .jpeg({ quality: 82, mozjpeg: true })
            .toFile(optimizedImagePath);

          // Use authenticated upload for content pages, public for covers.
          // The stored Cloudinary asset itself is now the optimized image.
          const isContentPage = pageType === "content";
          const cloudinaryResult = isContentPage
            ? await uploadSecureYearbookPage(optimizedImagePath, folderPath)
            : await uploadToCloudinary(optimizedImagePath, folderPath);

          await fs.unlink(optimizedImagePath).catch(() => {});
          
          // Use custom page number if provided (for pending pages), otherwise auto-assign
          const pageNumber = (pageType === "front_cover" || pageType === "back_cover") 
            ? 0 
            : (customPageNumber ? parseInt(customPageNumber as string) : await storage.getNextPageNumber(yearbookId));
          
          const page = await storage.createYearbookPage({
            yearbookId,
            title,
            imageUrl: cloudinaryResult.secureUrl,
            cloudinaryPublicId: cloudinaryResult.publicId,
            pageType,
            pageNumber,
            status: 'draft' // Always create as draft
          });
          
          // Mark yearbook as having unsaved drafts
          await db.update(yearbooks)
            .set({ hasUnsavedDrafts: true })
            .where(eq(yearbooks.id, yearbookId));
          
          // Clean up local file after successful upload
          await fs.unlink(uploadedImagePath);
          
          if (page.pageType === "content") {
            const protectedImageUrl = `/api/yearbook-page-image/${encodeURIComponent(page.id)}`;
            res.status(201).json({
              ...page,
              imageUrl: protectedImageUrl,
              viewerUrl: protectedImageUrl,
              thumbnailUrl: `${protectedImageUrl}?variant=thumbnail`,
              cloudinaryPublicId: null,
            });
          } else {
            res.status(201).json(page);
          }
        } catch (error: any) {
          console.error('Image upload to Cloudinary error:', error);
          // Clean up both the source and optimized temporary files on error.
          try {
            await fs.unlink(uploadedImagePath);
          } catch (cleanupError) {
            console.warn('Could not clean up local file:', cleanupError);
          }
          const optimizedImagePath = path.join(
            path.dirname(uploadedImagePath),
            `${path.parse(req.file.filename).name}-optimized.jpg`
          );
          await fs.unlink(optimizedImagePath).catch(() => {});
          
          return res.status(500).json({ 
            message: "Failed to upload image to Cloudinary",
            error: error.message 
          });
        }
      }
      
    } catch (error) {
      console.error("Error uploading page:", error);
      
      // Handle multer errors specifically
      if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ message: "File too large. Maximum size is 20MB." });
        }
        return res.status(400).json({ message: error.message });
      }
      
      res.status(500).json({ message: "Failed to upload page" });
    }
  });

  app.delete("/api/yearbooks/pages/:pageId", requireAuth, async (req: any, res) => {
    try {
      const { pageId } = req.params;
      const page = await storage.getYearbookPageById(pageId);
      if (!page) {
        return res.status(404).json({ message: "Page not found" });
      }
      const parentYearbook = await storage.getYearbookById(page.yearbookId);
      if (!parentYearbook) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, parentYearbook.schoolId)) || !(await isYearbookPublicationActive(parentYearbook.id))) return res.status(403).json({ message: "Book management access required" });
      if (parentYearbook.isPublished) return res.status(403).json({ message: "Published pages cannot be deleted." });
      
      // Draft-page deletion is immediate.
      const success = await storage.deleteYearbookPage(pageId);
      if (!success) {
        return res.status(500).json({ message: "Failed to delete page from database" });
      }

      // Renumber the remaining content pages from the current database state.
      if (page.pageType === "content") {
        const remainingPages = (await storage.getYearbookPages(page.yearbookId))
          .filter(remainingPage => remainingPage.pageType === "content")
          .sort((a, b) => a.pageNumber - b.pageNumber);

        const updates = remainingPages
          .map((remainingPage, index) => ({
            pageId: remainingPage.id,
            pageNumber: index + 1,
          }))
          .filter((update, index) => {
            const remainingPage = remainingPages[index];
            return remainingPage.pageNumber !== update.pageNumber;
          });

        if (updates.length > 0) {
          const reordered = await storage.reorderYearbookPages(page.yearbookId, updates);
          if (!reordered) {
            console.error("Page deleted, but remaining pages could not be renumbered", {
              yearbookId: page.yearbookId,
              updates,
            });
          }
        }
      }

      // Clean up the deleted page image file
      try {
        // Delete from Cloudinary if publicId exists
        if (page.cloudinaryPublicId) {
          await deleteFromCloudinary(page.cloudinaryPublicId);
          console.log(`Deleted from Cloudinary: ${page.cloudinaryPublicId}`);
        }
        
        // Also handle local file cleanup for backward compatibility
        const imageUrl = page.imageUrl;
        
        // Only clean up local files if not a Cloudinary URL
        if (!imageUrl.includes('cloudinary.com') && imageUrl.startsWith('/api/secure-image/yearbooks/')) {
          // Extract the file path from secure image URL
          // Format: /api/secure-image/yearbooks/filename OR /api/secure-image/yearbooks/pdf_pages_timestamp/filename
          const urlParts = imageUrl.split('/');
          const lastPart = urlParts[urlParts.length - 1]; // filename
          const secondLastPart = urlParts[urlParts.length - 2]; // might be folder or 'yearbooks'
          
          if (secondLastPart && secondLastPart.startsWith('pdf_pages_')) {
            // This is a PDF-extracted image in a subdirectory
            const folderPath = path.join(process.cwd(), 'public/uploads/yearbooks', secondLastPart);
            const filePath = path.join(folderPath, lastPart);
            
            // Delete the specific image file
            if (fsSync.existsSync(filePath)) {
              await fs.unlink(filePath);
              console.log(`Deleted PDF-extracted image: ${filePath}`);
            }
            
            // Check if the PDF folder is now empty and delete it
            try {
              const folderContents = await fs.readdir(folderPath);
              if (folderContents.length === 0) {
                await fs.rmdir(folderPath);
                console.log(`Deleted empty PDF folder: ${folderPath}`);
              }
            } catch (folderError) {
              console.warn(`Could not clean up PDF folder ${folderPath}:`, folderError);
            }
            
          } else {
            // This is a regular yearbook image
            const filePath = path.join(process.cwd(), 'public/uploads/yearbooks', lastPart);
            if (fsSync.existsSync(filePath)) {
              await fs.unlink(filePath);
              console.log(`Deleted yearbook image: ${filePath}`);
            }
          }
        }
        
      } catch (cleanupError) {
        console.warn('Could not clean up image file:', cleanupError);
        // Don't fail the delete operation if file cleanup fails
      }
      
      // Check if this page was part of a PDF upload batch and if it was the last page
      if (page.pdfUploadBatchId) {
        try {
          // Check if there are any remaining pages from this PDF batch
          const remainingPages = await storage.getPagesByBatchId(page.pdfUploadBatchId);
          
          if (!remainingPages || remainingPages.length === 0) {
            // This was the last page from the PDF - delete the source PDF from Cloudinary
            console.log(`Last page from PDF batch ${page.pdfUploadBatchId} deleted - cleaning up source PDF`);
            
            const batchParts = page.pdfUploadBatchId.split('-');
            // Check if this is the format with pdfPublicId (at least 4 parts: pdf-timestamp-random-publicId)
            if (batchParts.length >= 4 && batchParts[0] === 'pdf') {
              // Extract pdfPublicId (everything after the first 3 parts)
              const pdfPublicId = batchParts.slice(3).join('-');
              if (pdfPublicId) {
                try {
                  await deleteFromCloudinary(pdfPublicId);
                  console.log(`✅ Deleted source PDF from Cloudinary: ${pdfPublicId}`);
                } catch (pdfError) {
                  console.warn('⚠️  Could not delete source PDF from Cloudinary:', pdfError);
                }
              }
            }
          }
        } catch (batchCheckError) {
          console.warn('Could not check for remaining batch pages:', batchCheckError);
          // Don't fail the delete operation
        }
      }
      
      res.json({ message: "Draft page deleted successfully" });
    } catch (error) {
      console.error("Error deleting page:", error);
      res.status(500).json({ message: "Failed to delete page" });
    }
  });

  // Delete all pages from a PDF upload batch
  app.delete("/api/yearbooks/pdf-batch/:batchId(*)", requireAuth, async (req: any, res) => {
    try {
      const { batchId } = req.params;
      const pages = await storage.getPagesByBatchId(batchId);
      
      if (!pages || pages.length === 0) {
        return res.status(404).json({ message: "No pages found for this PDF upload" });
      }
      const parentYearbook = await storage.getYearbookById(pages[0].yearbookId);
      if (!parentYearbook) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, parentYearbook.schoolId)) || !(await isYearbookPublicationActive(parentYearbook.id))) return res.status(403).json({ message: "Book management access required" });
      if (parentYearbook.isPublished) return res.status(403).json({ message: "Published pages cannot be deleted." });
      
      console.log(`Deleting ${pages.length} pages from PDF batch: ${batchId}`);
      
      // Delete each page and its associated files
      for (const page of pages) {
        try {
          // Delete from database
          await storage.deleteYearbookPage(page.id);
          
          // Delete from Cloudinary if publicId exists
          if (page.cloudinaryPublicId) {
            await deleteFromCloudinary(page.cloudinaryPublicId);
            console.log(`Deleted from Cloudinary: ${page.cloudinaryPublicId}`);
          }
          
          // Also handle local file cleanup for backward compatibility
          const imageUrl = page.imageUrl;
          
          if (!imageUrl.includes('cloudinary.com') && imageUrl.startsWith('/api/secure-image/yearbooks/')) {
            const urlParts = imageUrl.split('/');
            const lastPart = urlParts[urlParts.length - 1];
            const secondLastPart = urlParts[urlParts.length - 2];
            
            if (secondLastPart && secondLastPart.startsWith('pdf_pages_')) {
              const folderPath = path.join(process.cwd(), 'public/uploads/yearbooks', secondLastPart);
              const filePath = path.join(folderPath, lastPart);
              
              if (fsSync.existsSync(filePath)) {
                await fs.unlink(filePath);
              }
            } else {
              const filePath = path.join(process.cwd(), 'public/uploads/yearbooks', lastPart);
              if (fsSync.existsSync(filePath)) {
                await fs.unlink(filePath);
              }
            }
          }
        } catch (pageError) {
          console.error(`Error deleting page ${page.id}:`, pageError);
          // Continue with other pages
        }
      }
      
      // Also delete the source PDF from Cloudinary if batch ID contains it
      // Format: pdf-${timestamp}-${random}-${pdfPublicId}
      try {
        const batchParts = batchId.split('-');
        // Check if this is the new format with pdfPublicId (at least 4 parts)
        if (batchParts.length >= 4 && batchParts[0] === 'pdf') {
          // Extract pdfPublicId (everything after the first 3 parts)
          const pdfPublicId = batchParts.slice(3).join('-');
          if (pdfPublicId) {
            await deleteFromCloudinary(pdfPublicId);
            console.log(`Deleted source PDF from Cloudinary: ${pdfPublicId}`);
          }
        }
      } catch (pdfError) {
        console.warn('Could not delete source PDF:', pdfError);
        // Don't fail the whole operation if PDF deletion fails
      }
      
      res.json({ 
        message: `Successfully deleted ${pages.length} pages from PDF upload`,
        deletedCount: pages.length 
      });
    } catch (error) {
      console.error("Error deleting PDF batch:", error);
      res.status(500).json({ message: "Failed to delete PDF batch" });
    }
  });

  // Reset upload type — destructive and permanently unavailable after publication.
  app.delete("/api/yearbooks/:yearbookId/reset-upload-type", requireAuth, async (req: any, res) => {
    try {
      const { yearbookId } = req.params;
      const target = await storage.getYearbookById(yearbookId);
      if (!target) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, target.schoolId)) || !(await isYearbookPublicationActive(target.id))) return res.status(403).json({ message: "Book management access required" });

      const { newUploadType } = req.body;
      if (!newUploadType || !["image", "pdf"].includes(newUploadType)) {
        return res.status(400).json({ message: "Invalid upload type. Must be 'image' or 'pdf'." });
      }
      if (target.isPublished) {
        return res.status(403).json({ message: "Upload type cannot be changed after publication. Existing pages are protected." });
      }
      if (target.uploadType === newUploadType) {
        return res.status(400).json({ message: "This Yearbook is already using that upload type." });
      }

      // Lock the Yearbook row and perform the database deletion + mode change atomically.
      // This closes the race where publication could happen after the initial check.
      const pages = await db.transaction(async (tx) => {
        const [lockedYearbook] = await tx.select().from(yearbooks)
          .where(eq(yearbooks.id, yearbookId))
          .for("update");
        if (!lockedYearbook) throw new Error("YEARBOOK_NOT_FOUND");
        if (lockedYearbook.isPublished) throw new Error("UPLOAD_TYPE_LOCKED_AFTER_PUBLICATION");
        if (lockedYearbook.uploadType === newUploadType) throw new Error("UPLOAD_TYPE_ALREADY_SELECTED");

        const existingPages = await tx.select().from(yearbookPages)
          .where(eq(yearbookPages.yearbookId, yearbookId));

        await tx.delete(yearbookPages).where(eq(yearbookPages.yearbookId, yearbookId));
        await tx.update(yearbooks)
          .set({ uploadType: newUploadType, detectedAspectRatio: null, hasUnsavedDrafts: false })
          .where(eq(yearbooks.id, yearbookId));

        return existingPages;
      });

      // Clean up external assets only after the protected database transaction commits.
      for (const page of pages) {
        try {
          if (page.cloudinaryPublicId) await deleteFromCloudinary(page.cloudinaryPublicId);

          const imageUrl = page.imageUrl;
          if (imageUrl && !imageUrl.includes("cloudinary.com") && imageUrl.startsWith("/api/secure-image/yearbooks/")) {
            const urlParts = imageUrl.split("/");
            const lastPart = urlParts[urlParts.length - 1];
            const secondLastPart = urlParts[urlParts.length - 2];
            const filePath = secondLastPart && secondLastPart.startsWith("pdf_pages_")
              ? path.join(process.cwd(), "public/uploads/yearbooks", secondLastPart, lastPart)
              : path.join(process.cwd(), "public/uploads/yearbooks", lastPart);
            if (fsSync.existsSync(filePath)) await fs.unlink(filePath);
          }
        } catch (err) {
          console.error(`Error cleaning up page ${page.id} after upload-mode reset:`, err);
        }
      }

      const batchIds = [...new Set(pages.map(page => page.pdfUploadBatchId).filter(Boolean))] as string[];
      for (const batchId of batchIds) {
        try {
          const batchParts = batchId.split("-");
          if (batchParts.length >= 4 && batchParts[0] === "pdf") {
            const pdfPublicId = batchParts.slice(3).join("-");
            if (pdfPublicId) await deleteFromCloudinary(pdfPublicId);
          }
        } catch (err) {
          console.warn("Could not delete source PDF for batch:", batchId, err);
        }
      }

      res.json({ message: `Upload type reset to '${newUploadType}'. All pages were deleted.`, deletedCount: pages.length });
    } catch (error: any) {
      if (error?.message === "UPLOAD_TYPE_LOCKED_AFTER_PUBLICATION") {
        return res.status(403).json({ message: "Upload type cannot be changed after publication. Existing pages are protected." });
      }
      if (error?.message === "UPLOAD_TYPE_ALREADY_SELECTED") {
        return res.status(400).json({ message: "This Yearbook is already using that upload type." });
      }
      if (error?.message === "YEARBOOK_NOT_FOUND") {
        return res.status(404).json({ message: "Yearbook not found" });
      }
      console.error("Error resetting upload type:", error);
      res.status(500).json({ message: "Failed to reset upload type" });
    }
  });

  // Apply a complete page-order change atomically.
  app.post("/api/yearbooks/:yearbookId/pages/reorder", requireAuth, async (req: any, res) => {
    try {
      const { yearbookId } = req.params;
      const target = await storage.getYearbookById(yearbookId);
      if (!target) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, target.schoolId)) || !(await isYearbookPublicationActive(target.id))) return res.status(403).json({ message: "Book management access required" });
      const updates = req.body?.updates;

      if (
        !Array.isArray(updates) ||
        updates.length > 500 ||
        updates.some((update: any) =>
          !update ||
          typeof update.pageId !== "string" ||
          !update.pageId ||
          !Number.isInteger(update.pageNumber) ||
          update.pageNumber < 1
        ) ||
        new Set(updates.map((update: any) => update.pageId)).size !== updates.length ||
        new Set(updates.map((update: any) => update.pageNumber)).size !== updates.length
      ) {
        return res.status(400).json({ message: "Invalid page reorder request" });
      }

      const reordered = await storage.reorderYearbookPages(yearbookId, updates);
      if (!reordered) {
        return res.status(400).json({ message: "One or more pages do not belong to this yearbook or cannot be reordered" });
      }

      return res.json({ success: true, updatedCount: updates.length });
    } catch (error) {
      console.error("Error applying yearbook page order:", error);
      return res.status(500).json({ message: "Failed to reorder yearbook pages" });
    }
  });

  // Reorder yearbook page
  app.patch("/api/yearbooks/pages/:pageId/reorder", requireAuth, async (req: any, res) => {
    try {
      const { pageId } = req.params;
      const currentPage = await storage.getYearbookPageById(pageId);
      if (!currentPage) return res.status(404).json({ message: "Page not found" });
      const target = await storage.getYearbookById(currentPage.yearbookId);
      if (!target) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, target.schoolId)) || !(await isYearbookPublicationActive(target.id))) return res.status(403).json({ message: "Book management access required for active Yearbooks only" });
      const { pageNumber } = req.body;

      if (typeof pageNumber !== 'number' || pageNumber < 1) {
        return res.status(400).json({ message: "Invalid page number" });
      }

      const updatedPage = await storage.updateYearbookPageOrder(pageId, pageNumber);
      if (!updatedPage) {
        return res.status(404).json({ message: "Page not found" });
      }

      res.json(updatedPage);
    } catch (error) {
      console.error("Error reordering page:", error);
      res.status(500).json({ message: "Failed to reorder page" });
    }
  });

  app.post("/api/yearbooks/:yearbookId/table-of-contents", requireAuth, async (req: any, res) => {
    try {
      const { yearbookId } = req.params;
      const target = await storage.getYearbookById(yearbookId);
      if (!target) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, target.schoolId)) || !(await isYearbookPublicationActive(target.id))) return res.status(403).json({ message: "Book management access required" });
      const tocItem = await storage.createTableOfContentsItem({
        title: String(req.body?.title || "").trim(),
        pageNumber: Number(req.body?.pageNumber),
        yearbookId
      });
      res.status(201).json(tocItem);
    } catch (error) {
      console.error("Error creating TOC item:", error);
      res.status(500).json({ message: "Failed to create table of contents item" });
    }
  });

  // Update table of contents item
  app.patch("/api/yearbooks/table-of-contents/:tocId", requireAuth, async (req: any, res) => {
    try {
      const { tocId } = req.params;
      const [existingToc] = await db.select().from(tableOfContents).where(eq(tableOfContents.id, tocId)).limit(1);
      if (!existingToc) return res.status(404).json({ message: "TOC item not found" });
      const target = await storage.getYearbookById(existingToc.yearbookId);
      if (!target) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, target.schoolId)) || !(await isYearbookPublicationActive(target.id))) return res.status(403).json({ message: "Book management access required" });
      const updates = {
        ...(typeof req.body?.title === "string" ? { title: req.body.title.trim() } : {}),
        ...(Number.isInteger(Number(req.body?.pageNumber)) && req.body?.pageNumber !== undefined
          ? { pageNumber: Number(req.body.pageNumber) }
          : {}),
      };
      const updatedItem = await storage.updateTableOfContentsItem(tocId, updates);
      if (!updatedItem) {
        return res.status(404).json({ message: "TOC item not found" });
      }
      res.json(updatedItem);
    } catch (error) {
      console.error("Error updating TOC item:", error);
      res.status(500).json({ message: "Failed to update table of contents item" });
    }
  });

  // Delete table of contents item
  app.delete("/api/yearbooks/table-of-contents/:tocId", requireAuth, async (req: any, res) => {
    try {
      const { tocId } = req.params;
      const [existingToc] = await db.select().from(tableOfContents).where(eq(tableOfContents.id, tocId)).limit(1);
      if (!existingToc) return res.status(404).json({ message: "TOC item not found" });
      const target = await storage.getYearbookById(existingToc.yearbookId);
      if (!target) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, target.schoolId)) || !(await isYearbookPublicationActive(target.id))) return res.status(403).json({ message: "Book management access required" });
      const success = await storage.deleteTableOfContentsItem(tocId);
      if (!success) {
        return res.status(404).json({ message: "TOC item not found" });
      }
      res.json({ message: "TOC item deleted successfully" });
    } catch (error) {
      console.error("Error deleting TOC item:", error);
      res.status(500).json({ message: "Failed to delete table of contents item" });
    }
  });

  // Update yearbook orientation, upload type, initialization status, and detected aspect ratio
  app.patch("/api/yearbooks/:yearbookId", requireAuth, async (req: any, res) => {
    try {
      const { yearbookId } = req.params;
      const target = await storage.getYearbookById(yearbookId);
      if (!target) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, target.schoolId)) || !(await isYearbookPublicationActive(target.id))) return res.status(403).json({ message: "Book management access required" });
      const { orientation, uploadType, isInitialized, detectedAspectRatio } = req.body;

      // Publishing locks upload/setup changes, but managers may still adjust
      // the page aspect ratio to correct how existing pages are displayed.
      if (target.isPublished) {
        const requestedFields = Object.keys(req.body || {});
        const isAspectRatioOnlyUpdate =
          requestedFields.length === 1 && requestedFields[0] === "detectedAspectRatio";
        if (!isAspectRatioOnlyUpdate) {
          return res.status(403).json({
            message: "Published Yearbooks only allow page aspect ratio changes. Upload and setup settings are locked.",
          });
        }
      }
      
      console.log('📝 Updating yearbook setup:', { yearbookId, orientation, uploadType, isInitialized, detectedAspectRatio });
      
      if (orientation && !["portrait", "landscape"].includes(orientation)) {
        return res.status(400).json({ message: "Invalid orientation. Must be 'portrait' or 'landscape'" });
      }
      
      if (uploadType && !["image", "pdf"].includes(uploadType)) {
        return res.status(400).json({ message: "Invalid upload type. Must be 'image' or 'pdf'" });
      }
      
      // Build update object
      const updates: any = {};
      if (orientation !== undefined) {
        updates.orientation = orientation;
      }
      if (uploadType !== undefined) {
        updates.uploadType = uploadType;
      }
      if (isInitialized !== undefined) {
        updates.isInitialized = isInitialized;
      }
      if (detectedAspectRatio !== undefined) {
        updates.detectedAspectRatio = detectedAspectRatio;
      }
      
      console.log('📦 Updates to apply:', updates);
      
      const updatedYearbook = await storage.updateYearbook(yearbookId, updates);
      if (!updatedYearbook) {
        console.error('❌ Yearbook not found:', yearbookId);
        return res.status(404).json({ message: "Yearbook not found" });
      }
      
      console.log('✅ Yearbook updated successfully:', { 
        id: updatedYearbook.id, 
        orientation: updatedYearbook.orientation, 
        uploadType: updatedYearbook.uploadType,
        isInitialized: updatedYearbook.isInitialized 
      });
      
      res.json(updatedYearbook);
    } catch (error: any) {
      if (error?.message === "UPLOAD_TYPE_LOCKED_AFTER_PUBLICATION") {
        return res.status(403).json({ message: "Upload type cannot be changed after publication. Existing pages are protected." });
      }
      console.error("❌ Error updating yearbook:", error);
      res.status(500).json({ message: "Failed to update yearbook" });
    }
  });

  // Update yearbook price
  app.patch("/api/yearbooks/:yearbookId/price", requireAuth, async (req: any, res) => {
    try {
      const { yearbookId } = req.params;
      const userId = req.user.id;
      const { price } = req.body;
      const yearbookForPricing = await storage.getYearbookById(yearbookId);
      if (!yearbookForPricing) return res.status(404).json({ message: "Publication not found" });
      if (!(await hasSchoolManagementAccess(req.user, yearbookForPricing.schoolId)) || !(await isYearbookPublicationActive(yearbookForPricing.id))) {
        return res.status(403).json({ message: "Only organization managers can change publication pricing" });
      }
      
      const priceNum = Number(price);
      if (!Number.isFinite(priceNum) || priceNum < 1000 || priceNum > 250000) {
        return res.status(400).json({ message: "Price must be between ₦1,000 and ₦250,000." });
      }

      const result = await storage.updateYearbookPrice(yearbookId, priceNum.toFixed(2), userId);
      
      if (!result.success) {
        return res.status(400).json({ message: result.message });
      }
      
      res.json(result);
    } catch (error) {
      console.error("Error updating yearbook price:", error);
      res.status(500).json({ message: "Failed to update yearbook price" });
    }
  });

  // Check if can increase yearbook price
  app.get("/api/yearbooks/:yearbookId/can-increase-price", async (req, res) => {
    try {
      const { yearbookId} = req.params;
      const result = await storage.canChangeYearbookPrice(yearbookId);
      res.json(result);
    } catch (error) {
      console.error("Error checking price increase eligibility:", error);
      res.status(500).json({ message: "Failed to check price increase eligibility" });
    }
  });

  // Configure how many interior pages non-purchasers can read in the public preview.
  app.patch("/api/yearbooks/:yearbookId/preview-settings", requireAuth, async (req: any, res) => {
    try {
      const { yearbookId } = req.params;
      const freePreviewPages = Number(req.body?.freePreviewPages);
      const target = await storage.getYearbookById(yearbookId);
      if (!target) return res.status(404).json({ message: "Yearbook not found" });
      if (!(await hasSchoolManagementAccess(req.user, target.schoolId)) || !(await isYearbookPublicationActive(target.id))) {
        return res.status(403).json({ message: "Only organization managers can change preview settings" });
      }
      if (!Number.isInteger(freePreviewPages) || ![1, 2].includes(freePreviewPages)) {
        return res.status(400).json({ message: "Choose either 1 or 2 free preview pages." });
      }
      const updated = await storage.updateYearbook(yearbookId, { freePreviewPages });
      if (!updated) return res.status(404).json({ message: "Yearbook not found" });
      res.json(updated);
    } catch (error) {
      console.error("Error updating Yearbook preview settings:", error);
      res.status(500).json({ message: "Failed to update preview settings" });
    }
  });

  // Update yearbook free status
  app.patch("/api/yearbooks/:yearbookId/free-status", requireAuth, async (req: any, res) => {
    try {
      const { yearbookId } = req.params;
      const { isFree } = req.body;
      const yearbookForPricing = await storage.getYearbookById(yearbookId);
      if (!yearbookForPricing) return res.status(404).json({ message: "Publication not found" });
      if (!(await hasSchoolManagementAccess(req.user, yearbookForPricing.schoolId)) || !(await isYearbookPublicationActive(yearbookForPricing.id))) {
        return res.status(403).json({ message: "Only organization managers can change publication access settings" });
      }
      const [linkedOtherPublication] = await db.select({ id: organizationBooks.id })
        .from(organizationBooks)
        .where(and(
          eq(organizationBooks.yearbookId, yearbookId),
          eq(organizationBooks.bookType, "other")
        )).limit(1);
      if (linkedOtherPublication && isFree) {
        return res.status(400).json({ message: "Other publications must remain paid. Set a price of at least ₦1,000 instead." });
      }
      
      if (typeof isFree !== 'boolean') {
        return res.status(400).json({ message: "isFree must be a boolean value" });
      }
      
      const updatedYearbook = await storage.updateYearbook(yearbookId, { isFree });
      
      if (!updatedYearbook) {
        return res.status(404).json({ message: "Yearbook not found" });
      }
      
      res.json(updatedYearbook);
    } catch (error) {
      console.error("Error updating yearbook free status:", error);
      res.status(500).json({ message: "Failed to update yearbook free status" });
    }
  });

  // Super Admin API Routes - Protected by middleware
  
  // Get all users
  app.get("/api/super-admin/users", requireSuperAdmin, async (req, res) => {
    try {
      const users = await storage.getAllUsers();
      // Remove passwords from response
      const safeUsers = users.map(user => {
        const { password, ...safeUser } = user;
        return safeUser;
      });
      res.json(safeUsers);
    } catch (error) {
      console.error("Error fetching users:", error);
      res.status(500).json({ message: "Failed to fetch users" });
    }
  });

  // Get all schools
  app.get("/api/super-admin/schools", requireSuperAdmin, async (req, res) => {
    try {
      const schools = await storage.getAllSchools();
      const schoolIds = schools.map(school => school.id);
      const adminUsers = schoolIds.length
        ? await db.select({
            schoolId: users.schoolId,
            username: users.username
          }).from(users).where(and(
            inArray(users.schoolId, schoolIds),
            or(eq(users.userType, "school"), eq(users.userType, "school_admin"))
          ))
        : [];
      const adminUsernameBySchool = new Map<string, string>();
      for (const adminUser of adminUsers) {
        if (adminUser.schoolId && !adminUsernameBySchool.has(adminUser.schoolId)) {
          adminUsernameBySchool.set(adminUser.schoolId, adminUser.username);
        }
      }

      const schoolsWithAdmin = schools.map(school => ({
        ...school,
        adminUsername: adminUsernameBySchool.get(school.id) || school.tempAdminCredentials?.username || null
      }));

      res.json(schoolsWithAdmin);
    } catch (error) {
      console.error("Error fetching schools:", error);
      res.status(500).json({ message: "Failed to fetch schools" });
    }
  });


  app.delete("/api/super-admin/users/:userId", requireSuperAdmin, async (req, res) => {
    try {
      const { userId } = req.params;
      const success = await storage.deleteUser(userId);
      
      if (success) {
        // Log the admin action
        await storage.logAdminAction(
          req.superAdmin.id,
          'deleted_user',
          'user',
          userId,
          { username: req.body.username || 'unknown' }
        );
        res.json({ message: "User deleted successfully" });
      } else {
        res.status(404).json({ message: "User not found" });
      }
    } catch (error) {
      console.error("Error deleting user:", error);
      res.status(500).json({ message: "Failed to delete user" });
    }
  });

  // Delete school
  app.delete("/api/super-admin/schools/:schoolId", requireSuperAdmin, async (req, res) => {
    try {
      const { schoolId } = req.params;
      
      // Get school info before deletion for Cloudinary cleanup
      const school = await storage.getSchool(schoolId);
      
      const success = await storage.deleteSchool(schoolId);
      
      if (success) {
        // Published Yearbook and Other assets are retained to protect buyer access.
        
        // Log the admin action
        await storage.logAdminAction(
          req.superAdmin.id,
          'deleted_school',
          'school',
          schoolId,
          { schoolName: req.body.schoolName || school?.name || 'unknown' }
        );
        res.json({ message: "School deleted successfully" });
      } else {
        res.status(404).json({ message: "School not found" });
      }
    } catch (error) {
      console.error("Error deleting school:", error);
      res.status(500).json({ message: "Failed to delete school" });
    }
  });

  // Update user role
  app.patch("/api/super-admin/users/:userId/role", requireSuperAdmin, async (req, res) => {
    try {
      const { userId } = req.params;
      const { userType } = req.body;
      
      const validRoles = ['viewer', 'school', 'super_admin'];
      if (!validRoles.includes(userType)) {
        return res.status(400).json({ message: "Invalid user type" });
      }

      const updatedUser = await storage.updateUserRole(userId, userType);
      
      if (updatedUser) {
        // Log the admin action
        await storage.logAdminAction(
          req.superAdmin.id,
          'updated_user_role',
          'user',
          userId,
          { newRole: userType, previousRole: req.body.previousRole }
        );
        
        const { password, ...safeUser } = updatedUser;
        res.json(safeUser);
      } else {
        res.status(404).json({ message: "User not found" });
      }
    } catch (error) {
      console.error("Error updating user role:", error);
      res.status(500).json({ message: "Failed to update user role" });
    }
  });


  app.get("/api/super-admin/logs", requireSuperAdmin, async (req, res) => {
    try {
      const logs = await storage.getAdminLogs();
      res.json(logs);
    } catch (error) {
      console.error("Error fetching admin logs:", error);
      res.status(500).json({ message: "Failed to fetch admin logs" });
    }
  });

  // Get login activity for super admin
  app.get("/api/super-admin/login-activity", requireSuperAdmin, async (req, res) => {
    try {
      const loginActivities = await storage.getLoginActivitiesByUser(req.superAdmin.id, 50);
      res.json(loginActivities);
    } catch (error) {
      console.error("Error fetching login activity:", error);
      res.status(500).json({ message: "Failed to fetch login activity" });
    }
  });

  // Serve a school's private verification document to authenticated super admins only.
  app.get("/api/super-admin/schools/:schoolId/verification-document", requireSuperAdmin, async (req, res) => {
    try {
      const school = await storage.getSchoolById(req.params.schoolId);
      if (!school || (!school.accreditationDocument && !school.accreditationCloudinaryId)) {
        return res.status(404).json({ message: "School verification document not found" });
      }

      // New uploads are stored durably as authenticated Cloudinary assets.
      if (school.accreditationCloudinaryId) {
        const extension = String(school.accreditationDocument || "").toLowerCase();
        const resourceType = extension === ".pdf" ? "raw" : "image";
        const signedUrl = generateSignedUrl(school.accreditationCloudinaryId, {
          expirySeconds: 300,
          resourceType
        });
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        return res.redirect(302, signedUrl);
      }

      // Backward compatibility for older local uploads that still exist on disk.
      const accreditationDirectory = path.resolve(process.cwd(), "public/uploads/accreditation");
      const documentPath = path.resolve(process.cwd(), school.accreditationDocument);
      const relativePath = path.relative(accreditationDirectory, documentPath);
      if (!relativePath || relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
        return res.status(403).json({ message: "Invalid verification document location" });
      }

      const document = await fs.readFile(documentPath);
      const extension = path.extname(documentPath).toLowerCase();
      const contentTypes: Record<string, string> = {
        ".pdf": "application/pdf",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg"
      };
      const contentType = contentTypes[extension];
      if (!contentType) {
        return res.status(415).json({ message: "Unsupported verification document format" });
      }

      res.setHeader("Content-Type", contentType);
      res.setHeader("Content-Disposition", `inline; filename="school-verification${extension}"`);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
      return res.send(document);
    } catch (error: any) {
      if (error?.code === "ENOENT") {
        return res.status(404).json({ message: "This older verification document is missing from the server. The school will need to upload it again." });
      }
      console.error("Error serving school verification document:", error);
      res.status(500).json({ message: "Failed to open school verification document" });
    }
  });

  // Get pending school requests
  app.get("/api/super-admin/pending-schools", requireSuperAdmin, async (req, res) => {
    try {
      const pendingSchools = await storage.getPendingSchools();
      res.json(pendingSchools);
    } catch (error) {
      console.error("Error fetching pending schools:", error);
      res.status(500).json({ message: "Failed to fetch pending schools" });
    }
  });

  // Approve school request - Creates the actual user account
  app.post("/api/super-admin/approve-school/:schoolId", requireSuperAdmin, async (req, res) => {
    try {
      const { schoolId } = req.params;
      
      // Get the pending school request with admin credentials
      const pendingSchool = await storage.getSchoolById(schoolId);
      if (!pendingSchool || pendingSchool.approvalStatus !== 'pending') {
        return res.status(404).json({ message: "Pending school request not found" });
      }
      
      if (!pendingSchool.tempAdminCredentials) {
        return res.status(400).json({ message: "Admin credentials not found for this school" });
      }
      
      // Generate 12-character alphanumeric activation code
      const generateActivationCode = () => {
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
        let result = '';
        for (let i = 0; i < 12; i++) {
          result += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return result;
      };

      let activationCode = generateActivationCode();
      // Ensure activation code is unique
      while (await storage.getSchoolByActivationCode(activationCode)) {
        activationCode = generateActivationCode();
      }

      // First approve the school
      const school = await storage.approveSchool(schoolId, req.superAdmin.id, activationCode);
      
      if (school) {
        // NOW create the actual school admin user account
        const adminCredentials = pendingSchool.tempAdminCredentials as any;
        const user = await storage.createUser({
          username: adminCredentials.username,
          password: adminCredentials.password,
          userType: "school", // Legacy compatibility while school dashboard routes are migrated
          role: "user", // Global account identity is a User; admin authority is organization-scoped
          firstName: adminCredentials.firstName,
          lastName: adminCredentials.lastName,
          dateOfBirth: "1970-01-01", // Legacy school registration does not collect admin DOB
          email: school.email,
          phoneNumber: school.phoneNumber,
          profileImage: null,
          schoolId: school.id, // Legacy relation retained for existing school-owned features
        });

        // Create the canonical Organization and attach the administrator through
        // a membership role. The legacy School record remains during migration.
        const [organization] = await db.insert(organizations).values({
          slug: `${school.username}-${school.id.slice(0, 8)}`.toLowerCase().replace(/[^a-z0-9-]/g, "-"),
          organizationType: school.organizationType || "secondary_school",
          name: school.name,
          description: school.aboutDescription,
          website: school.website,
          email: school.email,
          phoneNumber: school.phoneNumber,
          country: school.country,
          state: school.state,
          city: school.city,
          address: school.address,
          yearFounded: school.yearFounded,
          registrationNumber: school.registrationNumber,
          verificationDocumentId: school.accreditationCloudinaryId,
          logo: school.logo,
          coverPhoto: school.coverPhoto,
          approvalStatus: "approved",
          emailVerifiedAt: new Date(),
          approvedBy: req.superAdmin.id,
          approvedAt: new Date(),
          createdBy: user.id,
        }).returning();

        await db.insert(organizationMemberships).values({
          organizationId: organization.id,
          userId: user.id,
          role: "owner",
          status: "active",
          verificationStatus: "verified",
          joinedAt: new Date(),
        });

        await db.update(schools).set({ organizationId: organization.id }).where(eq(schools.id, school.id));

        // Clear the temporary credentials after creating the account
        await storage.clearTempAdminCredentials(schoolId);
        
        // Delete accreditation document after approval (save storage space)
        if (pendingSchool.accreditationDocument) {
          try {
            await fs.unlink(pendingSchool.accreditationDocument);
            console.log(`Deleted accreditation document: ${pendingSchool.accreditationDocument}`);
          } catch (error) {
            console.warn(`Failed to delete accreditation document: ${pendingSchool.accreditationDocument}`, error);
            // Don't fail the approval if file deletion fails
          }
        }
        
        // Log the admin action
        await storage.logAdminAction(
          req.superAdmin.id,
          'school_approval',
          'school',
          schoolId,
          { schoolName: school.name, activationCode, adminUsername: adminCredentials.username }
        );
        
        // Send approval email to the school with liquid glass template
        try {
          const domain = process.env.REPLIT_DEV_DOMAIN || 'localhost:5000';
          const protocol = process.env.REPLIT_DEV_DOMAIN ? 'https' : 'http';
          const loginUrl = `${protocol}://${domain}/login`;
          
          await sendEmail(
            school.email,
            `${school.name} - Organization Registration Approved`,
            createSchoolApprovalEmail(
              school.name,
              loginUrl
            )
          );
        } catch (emailError) {
          console.error("Failed to send approval email:", emailError);
          // Don't fail the approval if email sending fails
        }
        
        res.json({ 
          message: "School approved successfully and admin account created",
          school,
          activationCode, // Keep for internal purposes
          adminUsername: adminCredentials.username
        });
      } else {
        res.status(404).json({ message: "School not found" });
      }
    } catch (error) {
      console.error("Error approving school:", error);
      res.status(500).json({ message: "Failed to approve school" });
    }
  });

  // Reject school request
  app.post("/api/super-admin/reject-school/:schoolId", requireSuperAdmin, async (req, res) => {
    try {
      const { schoolId } = req.params;
      const { reason } = req.body;
      
      const school = await storage.rejectSchool(schoolId, req.superAdmin.id, reason);
      
      if (school) {
        // Log the admin action
        await storage.logAdminAction(
          req.superAdmin.id,
          'school_rejection',
          'school',
          schoolId,
          { schoolName: school.name, reason }
        );
        
        // Send rejection email to the school with liquid glass template
        try {
          await sendEmail(
            school.email,
            `${school.name} - Organization Registration Update`,
            createSchoolRejectionEmail(
              school.name,
              reason || 'Your registration does not meet our current requirements.'
            )
          );
        } catch (emailError) {
          console.error("Failed to send rejection email:", emailError);
          // Don't fail the rejection if email sending fails
        }
        
        res.json({ 
          message: "School request rejected",
          school
        });
      } else {
        res.status(404).json({ message: "School not found" });
      }
    } catch (error) {
      console.error("Error rejecting school:", error);
      res.status(500).json({ message: "Failed to reject school" });
    }
  });

  // Get analytics/statistics
  app.get("/api/super-admin/analytics", requireSuperAdmin, async (req, res) => {
    try {
      const [users, schools] = await Promise.all([
        storage.getAllUsers(),
        storage.getAllSchools()
      ]);

      const analytics = {
        totalUsers: users.length,
        usersByType: {
          viewers: users.filter(u => u.userType === 'viewer').length,
          schools: users.filter(u => u.userType === 'school').length,
          superAdmins: users.filter(u => u.userType === 'super_admin').length,
        },
        totalSchools: schools.length
      };

      res.json(analytics);
    } catch (error) {
      console.error("Error fetching analytics:", error);
      res.status(500).json({ message: "Failed to fetch analytics" });
    }
  });

  // Super Admin Year Management Routes
  
  // Get year purchases for a specific school (for super admin)
  app.get("/api/super-admin/school-years/:schoolId", requireSuperAdmin, async (req, res) => {
    try {
      const { schoolId } = req.params;
      const school = await storage.getSchoolById(schoolId);
      if (!school) {
        return res.status(404).json({ message: "School not found" });
      }

      const [yearbooks, paymentRecords] = await Promise.all([
        storage.getYearbooksBySchool(schoolId),
        storage.getPaymentRecordsBySchool(schoolId),
      ]);

      const paidYears = new Set<number>();
      for (const payment of paymentRecords) {
        if (payment.status !== "success" || !payment.cartItems) continue;
        try {
          const items = JSON.parse(payment.cartItems);
          for (const item of items) {
            if (item.schoolId === schoolId && Number.isInteger(Number(item.year))) {
              paidYears.add(Number(item.year));
            }
          }
        } catch {
          // Ignore malformed legacy cart snapshots; the Yearbook record remains authoritative.
        }
      }

      // Workspace availability now lives on the Yearbook itself.
      console.log(`Super Admin Year Management: Using CURRENT_YEAR = ${CURRENT_YEAR}`);
      const yearsList = [];

      for (let year = school.yearFounded; year <= CURRENT_YEAR; year++) {
        const existingYearbook = yearbooks.find((book) => Number(book.year) === Number(year));
        const isUnlocked = Boolean(existingYearbook?.isInitialized);
        yearsList.push({
          year: Number(year),
          id: existingYearbook?.id || null,
          purchased: isUnlocked,
          purchaseDate: isUnlocked ? (existingYearbook?.updatedAt || existingYearbook?.createdAt || null) : null,
          price: existingYearbook?.price || "1000.00",
          unlockedByAdmin: isUnlocked && !paidYears.has(Number(year)),
          orientation: existingYearbook?.orientation || null,
          uploadType: existingYearbook?.uploadType || null,
        });
      }
      
      res.json({
        school: {
          id: school.id,
          name: school.name,
          yearFounded: school.yearFounded
        },
        years: yearsList
      });
    } catch (error) {
      console.error("Error fetching school years:", error);
      res.status(500).json({ message: "Failed to fetch school years" });
    }
  });

  // Verify super admin password
  app.post("/api/super-admin/verify-password", requireSuperAdmin, async (req, res) => {
    try {
      const { password } = req.body;
      const user = req.superAdmin as any;
      
      // Get user with password from storage to verify
      const userWithPassword = await storage.getUserWithPassword(user.id);
      if (!userWithPassword) {
        return res.status(404).json({ message: 'User not found' });
      }
      
      // Use bcrypt to compare the password with the stored hash
      const isPasswordValid = await comparePassword(password, userWithPassword.password);
      if (isPasswordValid) {
        res.json({ success: true });
      } else {
        res.status(401).json({ message: 'Invalid password' });
      }
    } catch (error) {
      console.error('Error verifying password:', error);
      res.status(500).json({ message: 'Failed to verify password' });
    }
  });

  // Unlock/lock a year for an organization (super admin).
  app.post("/api/super-admin/unlock-year", requireSuperAdmin, async (req: any, res) => {
    try {
      const { schoolId, year, unlock, orientation, uploadType } = req.body;
      if (!schoolId || !Number.isInteger(Number(year)) || typeof unlock !== "boolean") {
        return res.status(400).json({ message: "Organization ID, year and unlock status are required." });
      }
      if (unlock && !uploadType) {
        return res.status(400).json({ message: "Upload type is required when unlocking a year." });
      }

      const school = await storage.getSchoolById(schoolId);
      if (!school) return res.status(404).json({ message: "Organization not found." });

      const existingYearbook = await storage.getYearbookBySchoolAndYear(schoolId, Number(year));
      let yearbook = existingYearbook;

      if (unlock) {
        if (existingYearbook) {
          yearbook = await storage.updateYearbook(existingYearbook.id, {
            orientation,
            uploadType,
            isInitialized: true,
            updatedAt: new Date(),
          });
        } else {
          yearbook = await storage.createYearbook({
            schoolId,
            year: Number(year),
            title: `${school.name} ${year} Yearbook`,
            orientation,
            uploadType,
            isInitialized: true,
            isPublished: false,
          });
        }
      } else if (existingYearbook) {
        // Locking a workspace must not delete its pages or revoke buyer entitlements.
        yearbook = await storage.updateYearbook(existingYearbook.id, {
          isInitialized: false,
          updatedAt: new Date(),
        });
      }

      const purchase = {
        id: yearbook?.id || null,
        year: Number(year),
        purchased: unlock,
        purchaseDate: unlock ? (yearbook?.updatedAt || new Date()) : null,
        price: yearbook?.price || "1000.00",
        unlockedByAdmin: unlock,
      };

      let deletedCartItems = 0;
      if (unlock) {
        deletedCartItems = await storage.deleteCartItemsBySchoolAndYear(schoolId, Number(year));
      }

      await storage.logAdminAction(
        req.superAdmin.id,
        unlock ? "unlocked_year" : "locked_year",
        "yearbook",
        yearbook?.id || `${schoolId}:${Number(year)}`,
        {
          schoolName: school.name,
          schoolId,
          year: Number(year),
          newStatus: unlock,
          orientation: unlock ? orientation : undefined,
          uploadType: unlock ? uploadType : undefined,
          deletedCartItems,
        }
      );

      res.json({
        message: `Year ${year} ${unlock ? "unlocked" : "locked"} for ${school.name}`,
        purchase,
        orientation: unlock ? orientation : undefined,
        uploadType: unlock ? uploadType : undefined,
      });
    } catch (error) {
      console.error("Error toggling year lock:", error);
      res.status(500).json({ message: "Failed to update year status." });
    }
  });

  // Paystack Payment Integration Routes
  
  // Create subaccount for school (revenue sharing setup)
  app.post("/api/schools/:schoolId/create-subaccount", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const { bankAccountNumber, bankCode } = req.body;
      
      // Validate required fields
      if (!bankAccountNumber || !bankCode) {
        return res.status(400).json({ 
          status: false, 
          message: "Bank account number and bank code are required" 
        });
      }

      // Get school details
      const school = await storage.getSchoolById(schoolId);
      if (!school) {
        return res.status(404).json({
          status: false,
          message: 'School not found'
        });
      }

      // First, verify the bank account with Paystack
      const bankVerificationResponse = await fetch(`https://api.paystack.co/bank/resolve?account_number=${bankAccountNumber}&bank_code=${bankCode}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json',
        }
      });

      const bankVerificationResult = await bankVerificationResponse.json();

      if (!bankVerificationResult.status) {
        return res.status(400).json({
          status: false,
          message: 'Bank account verification failed',
          error: bankVerificationResult.message
        });
      }

      // Create subaccount with Paystack
      const subaccountData = {
        business_name: school.name,
        settlement_bank: bankCode,
        account_number: bankAccountNumber,
        percentage_charge: 95, // Organization receives 95%
        description: `Revenue sharing subaccount for ${school.name}`,
        primary_contact_email: school.email,
        primary_contact_name: school.name,
        primary_contact_phone: null,
        metadata: {
          school_id: schoolId,
          account_holder_name: bankVerificationResult.data.account_name
        }
      };

      const paystackResponse = await fetch('https://api.paystack.co/subaccount', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(subaccountData)
      });

      const paystackResult = await paystackResponse.json();

      if (!paystackResult.status) {
        if (pendingPaymentRecord) await storage.updatePaymentStatus(reference, "failed");
        return res.status(400).json({
          status: false,
          message: 'Failed to create subaccount with Paystack',
          error: paystackResult.message
        });
      }

      // Update school with subaccount details
      const updatedSchool = await storage.updateSchoolSubaccount(
        schoolId,
        paystackResult.data.subaccount_code,
        bankAccountNumber,
        bankCode,
        'active'
      );

      res.json({
        status: true,
        message: 'Subaccount created successfully',
        data: {
          subaccount_code: paystackResult.data.subaccount_code,
          account_holder_name: bankVerificationResult.data.account_name,
          bank_name: bankVerificationResult.data.bank_name,
          revenue_share_percentage: 80
        }
      });
    } catch (error) {
      console.error('Error creating subaccount:', error);
      res.status(500).json({
        status: false,
        message: 'Internal server error while creating subaccount'
      });
    }
  });

  // Get available banks for subaccount setup
  app.get("/api/banks", async (req, res) => {
    try {
      const response = await fetch('https://api.paystack.co/bank', {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json',
        }
      });

      const result = await response.json();

      if (!result.status) {
        return res.status(400).json({
          status: false,
          message: 'Failed to fetch banks from Paystack',
          error: result.message
        });
      }

      res.json({
        status: true,
        data: result.data.map((bank: any) => ({
          name: bank.name,
          code: bank.code,
          slug: bank.slug
        }))
      });
    } catch (error) {
      console.error('Error fetching banks:', error);
      res.status(500).json({
        status: false,
        message: 'Internal server error while fetching banks'
      });
    }
  });

  // Verify bank account for preview (real-time verification)
  app.post("/api/banks/verify-preview", async (req, res) => {
    try {
      const { accountNumber, bankCode } = req.body;

      if (!accountNumber || !bankCode) {
        return res.status(400).json({
          status: false,
          message: 'Bank account number and bank code are required'
        });
      }

      // Verify bank account with Paystack
      const response = await fetch(`https://api.paystack.co/bank/resolve?account_number=${accountNumber}&bank_code=${bankCode}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json',
        }
      });

      const result = await response.json();

      if (!result.status) {
        return res.status(400).json({
          status: false,
          message: result.message || 'Unable to verify bank account'
        });
      }

      res.json({
        status: true,
        data: {
          account_name: result.data.account_name,
          bank_name: result.data.bank_name,
          account_number: accountNumber
        }
      });
    } catch (error) {
      console.error('Error verifying bank account:', error);
      res.status(500).json({
        status: false,
        message: 'Internal server error while verifying bank account'
      });
    }
  });

  // Send 2FA code for bank account change
  app.post("/api/schools/:schoolId/send-bank-2fa", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const { userId } = req.body;

      if (!userId) {
        return res.status(400).json({
          status: false,
          message: 'User ID is required'
        });
      }

      // Get user
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({
          status: false,
          message: 'User not found'
        });
      }

      // Verify user belongs to this school
      if (!(await hasSchoolManagementAccess(user, schoolId, ["owner", "admin"]))) {
        return res.status(403).json({
          status: false,
          message: 'Unauthorized organization access'
        });
      }

      // Check if user has an email
      if (!user.email) {
        return res.status(400).json({
          status: false,
          message: 'No email address on file. Please add an email to your profile first.'
        });
      }

      // Check cooldown (60 seconds)
      if (user.twoFactorCodeSentAt) {
        const now = new Date();
        const timeSinceLastSend = (now.getTime() - user.twoFactorCodeSentAt.getTime()) / 1000;
        if (timeSinceLastSend < 60) {
          const waitTime = Math.ceil(60 - timeSinceLastSend);
          return res.status(429).json({
            status: false,
            message: `Please wait ${waitTime} seconds before requesting another code.`
          });
        }
      }

      // Generate 6-digit code
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      const hashedCode = await hashPassword(code);

      // Set expiry (5 minutes)
      const expiresAt = new Date();
      expiresAt.setMinutes(expiresAt.getMinutes() + 5);

      // Update user with 2FA code
      await db.update(users)
        .set({
          twoFactorCode: hashedCode,
          twoFactorCodeExpiresAt: expiresAt,
          twoFactorCodeSentAt: new Date()
        })
        .where(eq(users.id, user.id));

      // Send 2FA code via email
      const emailHtml = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #1e3a8a;">Bank Account Change Verification</h2>
          <p>Hello ${user.fullName},</p>
          <p>You have requested to change your bank account information. Please use the following verification code:</p>
          <div style="background-color: #f3f4f6; padding: 20px; border-radius: 8px; text-align: center; margin: 20px 0;">
            <h1 style="color: #1e3a8a; font-size: 32px; margin: 0; letter-spacing: 5px;">${code}</h1>
          </div>
          <p>This code will expire in 5 minutes.</p>
          <p>If you did not request this change, please ignore this email and contact support immediately.</p>
          <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;">
          <p style="color: #6b7280; font-size: 12px;">This is an automated message, please do not reply.</p>
        </div>
      `;

      await sendEmail({
        to: user.email,
        subject: "Bank Account Change - Verification Code",
        text: `Your verification code is: ${code}. This code will expire in 5 minutes.`,
        html: emailHtml
      });

      res.json({
        status: true,
        message: 'Verification code sent to your email'
      });
    } catch (error) {
      console.error('Error sending bank 2FA code:', error);
      res.status(500).json({
        status: false,
        message: 'Failed to send verification code'
      });
    }
  });

  // Verify 2FA code for bank account change
  app.post("/api/schools/:schoolId/verify-bank-2fa", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const { userId, code } = req.body;

      if (!userId || !code) {
        return res.status(400).json({
          status: false,
          message: 'User ID and verification code are required'
        });
      }

      // Get user
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({
          status: false,
          message: 'User not found'
        });
      }

      if (!(await hasSchoolManagementAccess(user, schoolId, ["owner", "admin"]))) {
        return res.status(403).json({
          status: false,
          message: 'Unauthorized organization access'
        });
      }

      // Check if code exists and hasn't expired
      if (!user.twoFactorCode || !user.twoFactorCodeExpiresAt) {
        return res.status(400).json({
          status: false,
          message: 'No verification code found. Please request a new one.'
        });
      }

      const now = new Date();
      if (now > user.twoFactorCodeExpiresAt) {
        return res.status(400).json({
          status: false,
          message: 'Verification code has expired. Please request a new one.'
        });
      }

      // Verify code
      const isCodeValid = await comparePassword(code.trim(), user.twoFactorCode);
      if (!isCodeValid) {
        return res.status(401).json({
          status: false,
          message: 'Invalid verification code'
        });
      }

      // Don't clear the code yet - we'll clear it after successful bank account update
      // This prevents reuse but allows the update to proceed

      res.json({
        status: true,
        message: 'Verification code confirmed'
      });
    } catch (error) {
      console.error('Error verifying bank 2FA code:', error);
      res.status(500).json({
        status: false,
        message: 'Failed to verify code'
      });
    }
  });

  // Update school bank account (change existing account)
  app.post("/api/schools/:schoolId/update-account", async (req, res) => {
    try {
      const { schoolId } = req.params;
      const { bankAccountNumber, bankCode, userId } = req.body;

      if (!bankAccountNumber || !bankCode || !userId) {
        return res.status(400).json({
          status: false,
          message: 'Bank account number, bank code, and user ID are required'
        });
      }

      // Get current school to check restrictions
      const school = await storage.getSchool(schoolId);
      if (!school) {
        return res.status(404).json({
          status: false,
          message: 'School not found'
        });
      }

      if (!school.paystackSubaccountCode) {
        return res.status(400).json({
          status: false,
          message: 'No existing revenue sharing setup found. Please set up revenue sharing first.'
        });
      }

      // Check 30-day restriction
      if (school.lastBankAccountChange) {
        const now = new Date();
        const lastChange = new Date(school.lastBankAccountChange);
        const daysSinceLastChange = (now.getTime() - lastChange.getTime()) / (1000 * 60 * 60 * 24);
        
        if (daysSinceLastChange < 30) {
          const daysRemaining = Math.ceil(30 - daysSinceLastChange);
          return res.status(403).json({
            status: false,
            message: `You can only change your bank account once every 30 days. Please wait ${daysRemaining} more day${daysRemaining === 1 ? '' : 's'}.`,
            daysRemaining
          });
        }
      }

      // Get user and verify 2FA was completed
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({
          status: false,
          message: 'User not found'
        });
      }

      if (!(await hasSchoolManagementAccess(user, schoolId, ["owner", "admin"]))) {
        return res.status(403).json({
          status: false,
          message: 'Unauthorized organization access'
        });
      }

      // Verify that 2FA code exists and is still valid (hasn't been cleared)
      if (!user.twoFactorCode || !user.twoFactorCodeExpiresAt) {
        return res.status(400).json({
          status: false,
          message: '2FA verification required. Please verify your code first.'
        });
      }

      const now = new Date();
      if (now > user.twoFactorCodeExpiresAt) {
        return res.status(400).json({
          status: false,
          message: '2FA verification expired. Please request a new code.'
        });
      }

      // Verify the new bank account with Paystack
      const bankVerificationResponse = await fetch(`https://api.paystack.co/bank/resolve?account_number=${bankAccountNumber}&bank_code=${bankCode}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json',
        }
      });

      const bankVerificationResult = await bankVerificationResponse.json();

      if (!bankVerificationResult.status) {
        return res.status(400).json({
          status: false,
          message: 'Failed to verify bank account',
          error: bankVerificationResult.message
        });
      }

      // Update the existing subaccount with new bank details
      const updateResponse = await fetch(`https://api.paystack.co/subaccount/${school.paystackSubaccountCode}`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          bank_code: bankCode,
          account_number: bankAccountNumber
        })
      });

      const updateResult = await updateResponse.json();

      if (!updateResult.status) {
        return res.status(400).json({
          status: false,
          message: 'Failed to update account with Paystack',
          error: updateResult.message
        });
      }

      // Update school record with new bank details
      const updatedSchool = await storage.updateSchoolSubaccount(
        schoolId,
        school.paystackSubaccountCode,
        bankAccountNumber,
        bankCode,
        'active'
      );

      // Clear 2FA code after successful update
      await db.update(users)
        .set({
          twoFactorCode: null,
          twoFactorCodeExpiresAt: null,
          twoFactorCodeSentAt: null
        })
        .where(eq(users.id, userId));

      res.json({
        status: true,
        message: 'Bank account updated successfully',
        data: {
          account_holder_name: bankVerificationResult.data.account_name,
          bank_name: bankVerificationResult.data.bank_name,
          account_number: bankAccountNumber
        }
      });
    } catch (error) {
      console.error('Error updating bank account:', error);
      res.status(500).json({
        status: false,
        message: 'Internal server error while updating bank account'
      });
    }
  });

  // Paystack signs webhook bodies with HMAC-SHA512. Refunds revoke buyer access only
  // after Paystack confirms the refund has fully covered the original checkout.
  app.post("/api/payments/paystack-webhook", async (req: any, res) => {
    try {
      const secret = process.env.PAYSTACK_SECRET_KEY;
      const signature = req.get("x-paystack-signature");
      if (!secret || !signature || !Buffer.isBuffer(req.rawBody)) {
        return res.status(401).json({ message: "Invalid webhook signature." });
      }
      const expected = crypto.createHmac("sha512", secret).update(req.rawBody).digest("hex");
      const suppliedBuffer = Buffer.from(String(signature), "hex");
      const expectedBuffer = Buffer.from(expected, "hex");
      if (suppliedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(suppliedBuffer, expectedBuffer)) {
        return res.status(401).json({ message: "Invalid webhook signature." });
      }

      const event = req.body?.event;
      const eventData = req.body?.data || {};

      // Successful-payment webhooks complete publication purchases even if the
      // buyer closes the Paystack page before returning to Yearbuk.
      if (event === "charge.success") {
        const reference = String(eventData.reference || "");
        if (!reference || eventData.status !== "success" || eventData.currency !== "NGN") return res.sendStatus(200);
        const paymentRecord = await storage.getPaymentByReference(reference);
        if (!paymentRecord) return res.sendStatus(200);
        if (Number(eventData.amount) !== Number(paymentRecord.amount)) {
          console.error("Paystack charge.success amount mismatch:", reference);
          return res.status(400).json({ message: "Payment amount did not match the pending transaction." });
        }

        const items = await db.select().from(publicationTransactionItems)
          .where(eq(publicationTransactionItems.paymentRecordId, paymentRecord.id));
        if (!items.length) return res.sendStatus(200);

        const fulfilled = await db.transaction(async (tx) => {
          const [currentPayment] = await tx.select().from(paymentRecords)
            .where(eq(paymentRecords.id, paymentRecord.id)).limit(1);
          if (!currentPayment || currentPayment.status === "refunded") return false;

          const currentItems = await tx.select().from(publicationTransactionItems)
            .where(eq(publicationTransactionItems.paymentRecordId, paymentRecord.id));
          if (currentItems.some(item => item.refundedAt)) return false;

          for (const item of currentItems) {
            const [book] = await tx.select().from(organizationBooks)
              .where(eq(organizationBooks.id, item.organizationBookId)).limit(1);
            if (!book?.yearbookId) throw new Error("The purchased publication content could not be found.");
            const [linkedYearbook] = await tx.select({ id: yearbooks.id }).from(yearbooks)
              .where(eq(yearbooks.id, book.yearbookId)).limit(1);
            if (!linkedYearbook) throw new Error("The purchased publication content could not be found.");

            await tx.insert(publicationEntitlements).values({
              userId: paymentRecord.userId,
              organizationBookId: book.id,
              transactionItemId: item.id,
              grantedAt: new Date(),
            }).onConflictDoNothing();
          }

          await tx.update(paymentRecords).set({ status: "success", updatedAt: new Date() })
            .where(eq(paymentRecords.id, paymentRecord.id));
          return true;
        });

        if (fulfilled) await storage.clearUserCart(paymentRecord.userId);
        return res.sendStatus(200);
      }

      if (event !== "refund.processed") return res.sendStatus(200);
      const transactionReference = eventData.transaction?.reference || eventData.transaction_reference || eventData.reference;
      if (!transactionReference) return res.sendStatus(200);

      const paymentRecord = await storage.getPaymentByReference(String(transactionReference));
      if (!paymentRecord) return res.sendStatus(200);
      const refundAmount = Number(eventData.amount);
      // A partial refund does not cancel the entire multi-publication checkout.
      if (Number.isFinite(refundAmount) && refundAmount < Number(paymentRecord.amount)) {
        return res.sendStatus(200);
      }

      await db.transaction(async (tx) => {
        const items = await tx.select({ id: publicationTransactionItems.id })
          .from(publicationTransactionItems)
          .where(eq(publicationTransactionItems.paymentRecordId, paymentRecord.id));
        const itemIds = items.map(item => item.id);
        if (itemIds.length) {
          await tx.update(publicationTransactionItems)
            .set({ refundedAt: new Date() })
            .where(and(inArray(publicationTransactionItems.id, itemIds), sql`${publicationTransactionItems.refundedAt} IS NULL`));
          await tx.update(publicationEntitlements).set({
            revokedAt: new Date(),
            revocationReason: "paystack_refund",
          }).where(and(
            inArray(publicationEntitlements.transactionItemId, itemIds),
            sql`${publicationEntitlements.revokedAt} IS NULL`,
          ));
        }
        await tx.update(paymentRecords).set({ status: "refunded", updatedAt: new Date() })
          .where(eq(paymentRecords.id, paymentRecord.id));
      });
      return res.sendStatus(200);
    } catch (error) {
      console.error("Paystack webhook failed:", error);
      return res.status(500).json({ message: "Could not process Paystack webhook." });
    }
  });

  // Initialize payment with Paystack (with revenue sharing)
  app.post("/api/payments/initialize", requireAuth, async (req: any, res) => {
    try {
      const { email, firstName, lastName, phone, amount, cartItems, returnPath } = req.body;
      const userId = req.user.id;
      const isPublicationCart = (req.user.userType === "viewer" || req.user.userType === "user") &&
        Array.isArray(cartItems) && cartItems.length > 0 &&
        cartItems.every((item: any) => item.itemType === "yearbook" || item.itemType === "other" || !item.itemType);
      let resolvedPublicationItems: Array<{ organizationBookId: string; amountKobo: number; schoolId: string; bookType: string }> = [];
      let publicationSchool: any = null;
      let authoritativePublicationAmountKobo: number | null = null;

      if (isPublicationCart) {
        for (const item of cartItems) {
          const requestedType = item.itemType === "other" ? "other" : "yearbook";
          let book: typeof organizationBooks.$inferSelect | undefined;

          if (item.organizationBookId) {
            const [matchedBook] = await db.select().from(organizationBooks).where(and(
              eq(organizationBooks.id, item.organizationBookId),
              eq(organizationBooks.schoolId, item.schoolId),
              eq(organizationBooks.bookType, requestedType),
            )).limit(1);
            book = matchedBook;
          } else if (requestedType === "yearbook" && item.schoolId && Number.isInteger(Number(item.year))) {
            const [matchedYearbook] = await db.select().from(yearbooks).where(and(
              eq(yearbooks.schoolId, item.schoolId),
              eq(yearbooks.year, Number(item.year)),
              eq(yearbooks.isPublished, true),
            )).limit(1);
            if (matchedYearbook) {
              const [matchedBook] = await db.select().from(organizationBooks).where(and(
                eq(organizationBooks.yearbookId, matchedYearbook.id),
                eq(organizationBooks.schoolId, item.schoolId),
                eq(organizationBooks.bookType, "yearbook"),
              )).limit(1);
              book = matchedBook;
            }
          }

          if (!book || !book.yearbookId ||
              (requestedType === "other" &&
                (book.status !== "published" || !book.isAvailableForSale || book.isActive === false))) {
            return res.status(400).json({ status: false, message: "A publication in your cart is no longer available for purchase." });
          }

          const [linkedYearbook] = await db.select().from(yearbooks).where(and(
            eq(yearbooks.id, book.yearbookId),
            eq(yearbooks.schoolId, book.schoolId),
            eq(yearbooks.isPublished, true),
          )).limit(1);
          if (!linkedYearbook || linkedYearbook.isFree || !linkedYearbook.price) {
            return res.status(400).json({ status: false, message: "This publication is not currently available for purchase." });
          }
          const [existingEntitlement] = await db.select({ id: publicationEntitlements.id })
            .from(publicationEntitlements)
            .where(and(
              eq(publicationEntitlements.userId, userId),
              eq(publicationEntitlements.organizationBookId, book.id),
              sql`${publicationEntitlements.revokedAt} IS NULL`,
            )).limit(1);
          if (existingEntitlement) {
            return res.status(409).json({ status: false, message: "You already own this publication." });
          }

          const priceNaira = Number(linkedYearbook.price);
          if (!Number.isFinite(priceNaira) || priceNaira < 1000 || priceNaira > 250000) {
            return res.status(400).json({ status: false, message: "Publication price must be between ₦1,000 and ₦250,000." });
          }
          if (Number(item.quantity ?? 1) !== 1) {
            return res.status(400).json({ status: false, message: "A publication can only be purchased once per checkout." });
          }

          if (publicationSchool && publicationSchool.id !== book.schoolId) {
            return res.status(400).json({ status: false, message: "Please check out publications from one organization at a time." });
          }
          if (!publicationSchool) publicationSchool = await storage.getSchoolById(book.schoolId);
          if (!isSubaccountPurchaseReady(publicationSchool)) {
            await purgeSchoolCartItems(book.schoolId);
            return res.status(403).json({ status: false, message: "This organization cannot accept purchases right now. Its Paystack subaccount must be set up and activated." });
          }

          resolvedPublicationItems.push({
            organizationBookId: book.id,
            schoolId: book.schoolId,
            bookType: book.bookType,
            amountKobo: Math.round(priceNaira * 100),
          });
        }

        if (new Set(resolvedPublicationItems.map(item => item.organizationBookId)).size !== resolvedPublicationItems.length) {
          return res.status(400).json({ status: false, message: "Your cart contains the same publication more than once." });
        }
        authoritativePublicationAmountKobo = resolvedPublicationItems.reduce((sum, item) => sum + item.amountKobo, 0);
      }

      if (!isPublicationCart && Array.isArray(cartItems) && cartItems.some((item: any) => item.itemType === "other")) {
        if (cartItems.some((item: any) => item.itemType !== "other")) {
          return res.status(400).json({ status: false, message: "Other publications must be checked out separately for now." });
        }
        const exchangeRate = Number(req.body.exchangeRate);
        if (!Number.isFinite(exchangeRate) || exchangeRate < 500 || exchangeRate > 5000) {
          return res.status(400).json({ status: false, message: "A valid current exchange rate is required." });
        }
        let authoritativeTotal = 0;
        for (const item of cartItems) {
          const [book] = await db.select().from(organizationBooks).where(and(
            eq(organizationBooks.id, item.organizationBookId),
            eq(organizationBooks.schoolId, item.schoolId),
            eq(organizationBooks.bookType, "other"),
            eq(organizationBooks.status, "published"),
            eq(organizationBooks.isActive, true),
            eq(organizationBooks.isAvailableForSale, true)
          )).limit(1);
          if (!book?.yearbookId) return res.status(400).json({ status: false, message: "A publication in your cart is no longer available." });
          const [linkedYearbook] = await db.select().from(yearbooks).where(and(
            eq(yearbooks.id, book.yearbookId),
            eq(yearbooks.schoolId, book.schoolId),
            eq(yearbooks.isPublished, true)
          )).limit(1);
          if (!linkedYearbook || linkedYearbook.isFree || !linkedYearbook.price ||
              Number(linkedYearbook.price) !== Number(item.price)) {
            return res.status(400).json({ status: false, message: "A publication price changed. Refresh your cart before paying." });
          }
          authoritativeTotal += Number(linkedYearbook.price) * Number(item.quantity || 1) * exchangeRate;
        }
        if (Math.abs(authoritativeTotal - Number(amount)) > 2) {
          return res.status(400).json({ status: false, message: "Your cart total has changed. Refresh your cart before paying." });
        }
      }
      
      // Validate required fields - lastName is optional for school accounts
      if (!email || !phone || !Array.isArray(cartItems) || cartItems.length === 0 || !userId || (!isPublicationCart && !amount)) {
        return res.status(400).json({ 
          status: false, 
          message: "Missing required fields: email, firstName, phone, amount, cartItems, userId" 
        });
      }

      if (Array.isArray(cartItems) && cartItems.some((item: any) => item.itemType === "badge_slot")) {
        return res.status(400).json({ status: false, message: "Alumni badge slots are no longer available" });
      }

      // Create a unique reference for this payment
      const reference = `yearbook_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      // Calculate total amount in kobo
      const totalAmountKobo = authoritativePublicationAmountKobo ?? Math.round(Number(amount) * 100);
      let platformAmount = 0;
      let schoolAmount = 0;
      let splitCode = null;
      let subaccountCode = null;
      const hasYearbookPurchase = cartItems.some((item: any) => !item.itemType || item.itemType === "yearbook" || item.itemType === "other");
      const schoolId = isPublicationCart ? publicationSchool.id : (hasYearbookPurchase ? cartItems[0]?.schoolId : null);

      if (isPublicationCart) {
        platformAmount = Math.round(totalAmountKobo * 0.05);
        schoolAmount = totalAmountKobo - platformAmount;
        subaccountCode = publicationSchool.paystackSubaccountCode;
      } else {
        platformAmount = totalAmountKobo;
        schoolAmount = 0;
      }

      // Helper function to format phone number for Paystack (Nigerian format)
      const formatPhoneForPaystack = (phoneNumber: string) => {
        if (!phoneNumber) return "";
        
        // Remove all non-digit characters except + at the start
        let cleaned = phoneNumber.replace(/[\s\-\(\)\.]/g, "");
        
        // Remove leading + if present
        if (cleaned.startsWith("+")) {
          cleaned = cleaned.substring(1);
        }
        
        // Convert to standard international format with +
        // Handle Nigerian numbers: if starts with 0, replace with 234
        if (cleaned.startsWith("0") && cleaned.length >= 10) {
          return "+234" + cleaned.substring(1);
        }
        // If starts with 234, add +
        if (cleaned.startsWith("234") && cleaned.length >= 13) {
          return "+" + cleaned;
        }
        // If it looks like a Nigerian number without code, add +234
        if (/^[789]/.test(cleaned) && cleaned.length >= 9 && cleaned.length <= 10) {
          return "+234" + cleaned;
        }
        
        // If none of the above work, return with + if not present
        return cleaned.startsWith("+") ? cleaned : "+" + cleaned;
      };

      // Initialize payment with Paystack (with revenue sharing if subaccount exists)
      // Fix: Ensure customer names are properly formatted for Paystack
      const cleanFirstName = (firstName || '').trim();
      const cleanLastName = (lastName || '').trim();
      
      // Paystack requires both first_name and last_name to be non-empty for customer data to show
      const paystackFirstName = cleanFirstName || 'Customer';
      const paystackLastName = cleanLastName || 'Account';
      
      // Paystack uses the dashboard callback URL; keep the in-app return path in metadata.
      const safeReturnPath = typeof returnPath === 'string' && returnPath.startsWith('/') && !returnPath.startsWith('//')
        ? returnPath
        : '/cart';
      
      // Log payment initialization details in development
      if (process.env.NODE_ENV === 'development') {
        console.log('💰 Payment Initialization:', {
          reference,
          amount: totalAmountKobo / 100,
          hasYearbookPurchase,
          hasYearPurchase,
          usingSubaccount: !!subaccountCode,
          platformAmount: platformAmount / 100,
          schoolAmount: schoolAmount / 100,
        });
      }
      
      const paystackData = {
        email,
        first_name: paystackFirstName,
        last_name: paystackLastName,
        phone: formatPhoneForPaystack(phone),
        amount: totalAmountKobo,
        reference,
        currency: 'NGN',
        // Use the backend verifier as the transaction callback instead of relying on
        // the Paystack dashboard callback, which may send users to the home page.
        callback_url: `${getAppBaseUrl(req)}/api/payments/verify`,
        metadata: {
          cart_items: cartItems.length,
          user_id: userId,
          school_id: schoolId,
          return_path: safeReturnPath,
          platform_amount: platformAmount,
          school_amount: schoolAmount,
          items: cartItems.map((item: any) => ({
            school_id: item.schoolId,
            year: item.year,
            price: item.price
          }))
        },
        ...(subaccountCode && {
          subaccount: subaccountCode,
          transaction_charge: platformAmount,
          bearer: 'subaccount'
        })
      };

      let pendingPaymentRecord: Awaited<ReturnType<typeof storage.createPaymentRecord>> | null = null;
      if (isPublicationCart) {
        pendingPaymentRecord = await storage.createPaymentRecord({
          reference,
          email,
          amount: totalAmountKobo,
          userId,
          status: "pending",
          cartItems: "[]",
          schoolId,
          splitCode,
          subaccountCode,
          platformAmount,
          schoolAmount,
          splitStatus: "pending",
        });
        await db.insert(publicationTransactionItems).values(resolvedPublicationItems.map(item => ({
          paymentRecordId: pendingPaymentRecord!.id,
          organizationBookId: item.organizationBookId,
          amountKobo: item.amountKobo,
        })));
      }

      const paystackResponse = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(paystackData)
      });

      const paystackResult = await paystackResponse.json();

      if (!paystackResult.status) {
        return res.status(400).json({
          status: false,
          message: 'Failed to initialize payment with Paystack',
          error: paystackResult.message
        });
      }

      if (!pendingPaymentRecord) {
        await storage.createPaymentRecord({
          reference,
          email,
          amount: totalAmountKobo,
          userId,
          status: "pending",
          cartItems: JSON.stringify(cartItems),
          paystackData: JSON.stringify(paystackResult.data),
          schoolId,
          splitCode,
          subaccountCode,
          platformAmount,
          schoolAmount,
          splitStatus: "pending",
        });
      } else {
        await db.update(paymentRecords)
          .set({ paystackData: JSON.stringify(paystackResult.data) })
          .where(eq(paymentRecords.id, pendingPaymentRecord.id));
      }

      res.json({
        status: true,
        message: 'Payment initialized successfully',
        data: {
          authorization_url: paystackResult.data.authorization_url,
          access_code: paystackResult.data.access_code,
          reference: paystackResult.data.reference
        }
      });
    } catch (error) {
      console.error('Error initializing payment:', error);
      res.status(500).json({
        status: false,
        message: 'Internal server error while initializing payment'
      });
    }
  });

  // Verify payment with Paystack
  app.get(["/api/payments/verify", "/api/payments/verify/:reference"], async (req, res) => {
    try {
      const queryReference = typeof req.query.reference === 'string'
        ? req.query.reference
        : typeof req.query.trxref === 'string'
        ? req.query.trxref
        : '';
      const reference = req.params.reference || queryReference;

      if (!reference) {
        return res.status(400).json({
          status: false,
          message: 'Payment reference is required'
        });
      }

      // Verify payment with Paystack
      const paystackResponse = await fetch(`https://api.paystack.co/transaction/verify/${reference}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
          'Content-Type': 'application/json',
        }
      });

      const paystackResult = await paystackResponse.json();

      if (!paystackResult.status) {
        return res.status(400).json({
          status: false,
          message: 'Failed to verify payment with Paystack',
          error: paystackResult.message
        });
      }

      const paymentData = paystackResult.data;

      // Get payment record from database
      const paymentRecord = await storage.getPaymentByReference(reference);
      
      if (!paymentRecord) {
        return res.status(404).json({
          status: false,
          message: 'Payment record not found'
        });
      }
      const publicationItems = await db.select().from(publicationTransactionItems)
        .where(eq(publicationTransactionItems.paymentRecordId, paymentRecord.id));

      // Use the original in-app route after verification, defaulting to the cart.
      const appBaseUrl = getAppBaseUrl(req);
      const safeReturnPath = typeof paymentData.metadata?.return_path === 'string' &&
        paymentData.metadata.return_path.startsWith('/') &&
        !paymentData.metadata.return_path.startsWith('//')
        ? paymentData.metadata.return_path
        : '/cart';
      const [pathAndQuery, hashFragment = ''] = safeReturnPath.split('#', 2);
      const buildPaymentRedirectUrl = (status: 'success' | 'failed') => {
        const separator = pathAndQuery.includes('?') ? '&' : '?';
        const hash = hashFragment ? `#${hashFragment}` : '';
        return `${appBaseUrl}${pathAndQuery}${separator}payment=${status}&reference=${encodeURIComponent(reference)}${hash}`;
      };

      // A late callback must never restore access after a completed refund.
      if (paymentRecord.status === "refunded" || publicationItems.some(item => item.refundedAt)) {
        return res.redirect(buildPaymentRedirectUrl("failed"));
      }

      // Paystack may retry callbacks, and users may refresh the callback URL.
      // Do not create duplicate year-purchase rows for an already processed payment.
      if (paymentRecord.status === 'success' && publicationItems.length === 0) {
        return res.redirect(buildPaymentRedirectUrl('success'));
      }
      
      // Log payment verification details in development
      if (process.env.NODE_ENV === 'development') {
        console.log('💳 Payment Verification:', {
          reference,
          status: paymentData.status,
          gateway_response: paymentData.gateway_response,
          appBaseUrl,
          safeReturnPath
        });
      }

      // Check if payment was successful
      // Paystack can return different success messages: "Successful", "Approved", "Payment authorized."
      if (paymentData.status === 'success') {
        if (paymentData.reference !== reference ||
            paymentData.currency !== "NGN" ||
            Number(paymentData.amount) !== Number(paymentRecord.amount)) {
          return res.status(400).json({ status: false, message: "Paystack payment details did not match the recorded transaction." });
        }

        if (publicationItems.length > 0) {
          // Fulfil a publication purchase atomically. Retrying a callback repairs
          // missing entitlements without creating duplicate access records.
          await db.transaction(async (tx) => {
            for (const item of publicationItems) {
              const [book] = await tx.select().from(organizationBooks)
                .where(eq(organizationBooks.id, item.organizationBookId)).limit(1);
              if (!book?.yearbookId) throw new Error("The purchased publication content could not be found.");
              const [linkedYearbook] = await tx.select().from(yearbooks)
                .where(eq(yearbooks.id, book.yearbookId)).limit(1);
              if (!linkedYearbook) throw new Error("The purchased publication content could not be found.");

              await tx.insert(publicationEntitlements).values({
                userId: paymentRecord.userId,
                organizationBookId: book.id,
                transactionItemId: item.id,
                grantedAt: new Date(),
              }).onConflictDoNothing();
            }

            await tx.update(paymentRecords).set({
              status: "success",
              updatedAt: new Date(),
            }).where(eq(paymentRecords.id, paymentRecord.id));
          });

          await storage.clearUserCart(paymentRecord.userId);
          return res.redirect(buildPaymentRedirectUrl('success'));
        }

        // Update payment status in database for non-publication charges.
        await storage.updatePaymentStatus(reference, 'success');

        // Process the cart items and create purchases
        const cartItems = JSON.parse(paymentRecord.cartItems);
        const userId = paymentRecord.userId;

        // Fulfill each cart item according to its explicit product type.
        // Legacy school carts may be labelled "yearbook" because the old UI omitted itemType;
        // account type keeps those existing school payments on the workspace path.
        const user = await storage.getUserById(userId);
        if (!user) {
          throw new Error(`Payment user ${userId} was not found`);
        }
        
        for (const item of cartItems) {
          if (
            item.schoolId &&
            await hasSchoolManagementAccess(user, item.schoolId, ["owner", "admin"]) &&
            (item.itemType === "year" || item.itemType === "yearbook" || !item.itemType)
          ) {
            await storage.createYearPurchase({
              schoolId: item.schoolId,
              year: item.year,
              purchased: true,
              price: item.price || "4.99",
              purchaseDate: new Date(),
              paymentReference: reference
            });
            
            // Initialize the workspace from the selected upload type. Orientation is optional
            // in the school setup dialog and can be selected later in yearbook management.
            if (item.uploadType) {
              const existingYearbook = await storage.getYearbookBySchoolAndYear(item.schoolId, item.year);
              
              if (!existingYearbook) {
                await storage.createYearbook({
                  schoolId: item.schoolId,
                  year: item.year,
                  title: `${item.year} Yearbook`,
                  isPublished: false,
                  isInitialized: true,
                  orientation: item.orientation || null,
                  uploadType: item.uploadType
                });
              } else {
                await storage.updateYearbook(existingYearbook.id, {
                  ...(item.orientation ? { orientation: item.orientation } : {}),
                  uploadType: item.uploadType,
                  isInitialized: true
                });
              }
            }
          } else {
            throw new Error(`Invalid cart item type "${item.itemType}" for ${user.userType} account`);
          }
        }
        
        // Clear the user's cart after successful payment
        await storage.clearUserCart(userId);

        // Redirect to success page
        const successUrl = buildPaymentRedirectUrl('success');
        console.log('✅ Payment successful, redirecting to:', successUrl);
        res.redirect(successUrl);
      } else {
        // Payment failed - update status
        await storage.updatePaymentStatus(reference, 'failed');
        
        // Redirect to failure page
        const failureUrl = buildPaymentRedirectUrl('failed');
        console.log('❌ Payment failed, redirecting to:', failureUrl);
        res.redirect(failureUrl);
      }
    } catch (error) {
      console.error('Error verifying payment:', error);
      res.status(500).json({
        status: false,
        message: 'Internal server error while verifying payment'
      });
    }
  });

  // Get payment status (for frontend polling)
  app.get("/api/payments/status/:reference", async (req, res) => {
    try {
      const { reference } = req.params;
      
      const paymentRecord = await storage.getPaymentByReference(reference);
      
      if (!paymentRecord) {
        return res.status(404).json({
          status: false,
          message: 'Payment record not found'
        });
      }

      res.json({
        status: true,
        data: {
          reference: paymentRecord.reference,
          status: paymentRecord.status,
          amount: paymentRecord.amount,
          email: paymentRecord.email
        }
      });
    } catch (error) {
      console.error('Error getting payment status:', error);
      res.status(500).json({
        status: false,
        message: 'Internal server error while getting payment status'
      });
    }
  });

  // Publisher Agreement: organizations must accept the active version before their first paid publication.
  app.get("/api/publisher-agreement/active", requireAuth, async (_req, res) => {
    try {
      const [agreement] = await db.select({
        id: publisherAgreementVersions.id,
        version: publisherAgreementVersions.version,
        terms: publisherAgreementVersions.terms,
        contentHash: publisherAgreementVersions.contentHash,
      }).from(publisherAgreementVersions)
        .where(eq(publisherAgreementVersions.isActive, true)).limit(1);
      if (!agreement) return res.status(404).json({ message: "No active Publisher Agreement is configured." });
      res.json(agreement);
    } catch (error) {
      console.error("Could not load Publisher Agreement:", error);
      res.status(500).json({ message: "Could not load Publisher Agreement." });
    }
  });

  app.get("/api/schools/:schoolId/publisher-agreement", requireAuth, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId))) return res.status(403).json({ message: "Organization management access required." });
      const [agreement] = await db.select().from(publisherAgreementVersions)
        .where(eq(publisherAgreementVersions.isActive, true)).limit(1);
      if (!agreement) return res.status(404).json({ message: "No active Publisher Agreement is configured." });
      const [acceptance] = await db.select({ id: publisherAgreementAcceptances.id, acceptedAt: publisherAgreementAcceptances.acceptedAt })
        .from(publisherAgreementAcceptances)
        .where(and(
          eq(publisherAgreementAcceptances.schoolId, schoolId),
          eq(publisherAgreementAcceptances.agreementVersionId, agreement.id),
        )).limit(1);
      res.json({ agreement, accepted: !!acceptance, acceptance: acceptance || null });
    } catch (error) {
      console.error("Could not load organization Publisher Agreement status:", error);
      res.status(500).json({ message: "Could not load Publisher Agreement status." });
    }
  });

  app.post("/api/schools/:schoolId/publisher-agreement/accept", requireAuth, async (req: any, res) => {
    try {
      const { schoolId } = req.params;
      if (!(await hasSchoolManagementAccess(req.user, schoolId, ["owner", "admin"]))) return res.status(403).json({ message: "Only an organization owner or admin can accept the Publisher Agreement." });
      const [agreement] = await db.select().from(publisherAgreementVersions)
        .where(eq(publisherAgreementVersions.isActive, true)).limit(1);
      if (!agreement) return res.status(404).json({ message: "No active Publisher Agreement is configured." });
      if (req.body?.agreementVersionId !== agreement.id) return res.status(409).json({ message: "The Publisher Agreement has changed. Reload it before accepting." });
      const [acceptance] = await db.insert(publisherAgreementAcceptances).values({
        schoolId,
        acceptedBy: req.user.id,
        agreementVersionId: agreement.id,
        ipAddress: req.ip || null,
        userAgent: req.get("user-agent") || null,
      }).onConflictDoNothing().returning();
      res.json({ accepted: true, agreementVersion: agreement.version, acceptance: acceptance || null });
    } catch (error) {
      console.error("Could not record Publisher Agreement acceptance:", error);
      res.status(500).json({ message: "Could not record Publisher Agreement acceptance." });
    }
  });

  // Publication access codes: generated by the organization for one published
  // Yearbook or Other publication, and redeemed once by an authenticated user.
  app.post("/api/yearbook-codes/create", requireAuth, async (req: any, res) => {
    try {
      const { organizationBookId, count } = req.body || {};
      if (typeof organizationBookId !== "string" || !organizationBookId || !Number.isInteger(count) || count < 1 || count > 100) {
        return res.status(400).json({ message: "Choose a publication and a code count between 1 and 100." });
      }

      const [book] = await db.select().from(organizationBooks)
        .where(eq(organizationBooks.id, organizationBookId)).limit(1);
      if (!book || !["yearbook", "other"].includes(book.bookType) || book.status !== "published" || !book.yearbookId) {
        return res.status(404).json({ message: "Published Yearbook or Other publication not found." });
      }
      if (!(await hasSchoolManagementAccess(req.user, book.schoolId))) {
        return res.status(403).json({ message: "Publication management access required." });
      }
      const [linkedYearbook] = await db.select().from(yearbooks)
        .where(eq(yearbooks.id, book.yearbookId)).limit(1);
      if (!linkedYearbook) return res.status(404).json({ message: "Publication content not found." });
      if (linkedYearbook.isFree) {
        return res.status(400).json({ message: "Access codes are only available for paid publications." });
      }

      const generatedCodes = Array.from({ length: count }, () => {
        const raw = crypto.randomBytes(6).toString("hex").toUpperCase();
        return raw.match(/.{1,4}/g)!.join("-");
      });
      const created = await db.insert(yearbookCodes).values(generatedCodes.map((code) => ({
        organizationBookId: book.id,
        createdBy: req.user.id,
        code,
      }))).returning();

      res.status(201).json({
        codes: created,
        message: count + " publication access code(s) generated successfully.",
      });
    } catch (error) {
      console.error("Error creating publication access codes:", error);
      res.status(500).json({ message: "Failed to generate publication access codes." });
    }
  });

  app.get("/api/yearbook-codes/school/:schoolId", requireAuth, async (req: any, res) => {
    const { schoolId } = req.params;
    if (!(await hasSchoolManagementAccess(req.user, schoolId))) {
      return res.status(403).json({ message: "Publication management access required." });
    }
    try {
      const codes = await storage.getYearbookCodesBySchool(schoolId);
      res.json(codes);
    } catch (error) {
      console.error("Error fetching publication access codes:", error);
      res.status(500).json({ message: "Failed to fetch publication access codes." });
    }
  });

  app.delete("/api/yearbook-codes/publication/:organizationBookId", requireAuth, async (req: any, res) => {
    try {
      const { organizationBookId } = req.params;
      const [book] = await db.select().from(organizationBooks)
        .where(eq(organizationBooks.id, organizationBookId)).limit(1);
      if (!book) return res.status(404).json({ message: "Publication not found." });
      if (!(await hasSchoolManagementAccess(req.user, book.schoolId))) {
        return res.status(403).json({ message: "Publication management access required." });
      }
      const disabled = await db.update(yearbookCodes).set({ disabledAt: new Date() })
        .where(and(
          eq(yearbookCodes.organizationBookId, organizationBookId),
          eq(yearbookCodes.isUsed, false),
          sql`${yearbookCodes.disabledAt} IS NULL`,
        )).returning({ id: yearbookCodes.id });
      res.json({ success: true, disabledCount: disabled.length });
    } catch (error) {
      console.error("Error disabling publication access codes:", error);
      res.status(500).json({ message: "Failed to disable publication access codes." });
    }
  });

  app.delete("/api/yearbook-codes/:codeId", requireAuth, async (req: any, res) => {
    try {
      const [code] = await db.select().from(yearbookCodes)
        .where(eq(yearbookCodes.id, req.params.codeId)).limit(1);
      if (!code) return res.status(404).json({ message: "Access code not found." });
      const [book] = await db.select().from(organizationBooks)
        .where(eq(organizationBooks.id, code.organizationBookId)).limit(1);
      if (!book || !(await hasSchoolManagementAccess(req.user, book.schoolId))) {
        return res.status(403).json({ message: "Publication management access required." });
      }
      await db.update(yearbookCodes).set({ disabledAt: new Date() })
        .where(eq(yearbookCodes.id, code.id));
      res.json({ success: true });
    } catch (error) {
      console.error("Error disabling publication access code:", error);
      res.status(500).json({ message: "Failed to disable access code." });
    }
  });

  app.post("/api/yearbook-codes/redeem", requireAuth, async (req: any, res) => {
    const codeValue = typeof req.body?.code === "string" ? req.body.code.trim().toUpperCase() : "";
    if (!codeValue) return res.status(400).json({ message: "Enter an access code." });

    try {
      const result = await db.transaction(async (tx) => {
        const [code] = await tx.select().from(yearbookCodes)
          .where(eq(yearbookCodes.code, codeValue)).limit(1);
        if (!code || code.isUsed || code.disabledAt || !code.organizationBookId) {
          return { success: false, message: "This access code is invalid, disabled or already used." };
        }

        const [book] = await tx.select().from(organizationBooks)
          .where(eq(organizationBooks.id, code.organizationBookId)).limit(1);
        if (!book || !book.yearbookId || book.status === "deleted") {
          return { success: false, message: "The publication linked to this code is no longer available." };
        }
        const [yearbook] = await tx.select().from(yearbooks)
          .where(eq(yearbooks.id, book.yearbookId)).limit(1);
        if (!yearbook || yearbook.isFree) {
          return { success: false, message: "This access code cannot be redeemed for a free or unavailable publication." };
        }

        const [existingEntitlement] = await tx.select({ id: publicationEntitlements.id })
          .from(publicationEntitlements)
          .where(and(
            eq(publicationEntitlements.userId, req.user.id),
            eq(publicationEntitlements.organizationBookId, book.id),
            sql`${publicationEntitlements.revokedAt} IS NULL`,
          )).limit(1);
        if (existingEntitlement) {
          return { success: true, alreadyOwned: true, message: "You already have access to this publication." };
        }

        const [claimedCode] = await tx.update(yearbookCodes).set({
          isUsed: true,
          usedBy: req.user.id,
          usedAt: new Date(),
        }).where(and(
          eq(yearbookCodes.id, code.id),
          eq(yearbookCodes.isUsed, false),
          sql`${yearbookCodes.disabledAt} IS NULL`,
        )).returning();
        if (!claimedCode) return { success: false, message: "This access code has already been used." };

        await tx.insert(publicationEntitlements).values({
          userId: req.user.id,
          organizationBookId: book.id,
          accessCodeId: code.id,
          grantedAt: new Date(),
        }).onConflictDoNothing();

        return { success: true, message: "Publication access granted successfully." };
      });

      if (!result.success) return res.status(400).json(result);
      return res.json(result);
    } catch (error) {
      console.error("Error redeeming publication access code:", error);
      return res.status(500).json({ message: "Failed to redeem access code." });
    }
  });

  // Check user yearbook access
  app.get("/api/yearbook-access/:userId/:schoolId/:year", async (req, res) => {
    const { userId, schoolId, year } = req.params;
    
    const validYear = validateYear(year);
    if (validYear === null) {
      return res.status(400).json({ error: "Invalid or missing year parameter" });
    }
    
    // In beta mode all yearbooks are free — always grant access
    if (BETA_VERSION) {
      return res.json({ hasAccess: true });
    }
    
    try {
      const hasAccess = await storage.checkUserYearbookAccess(userId, schoolId, validYear);
      res.json({ hasAccess });
    } catch (error) {
      console.error('Error checking yearbook access:', error);
      res.status(500).json({ message: "Failed to check access" });
    }
  });

  // Secure Cloudinary Images - Get signed URLs for yearbook pages
  app.get("/api/yearbooks/:schoolId/:year/secure-images", requireAuth, checkYearbookAccess, async (req, res) => {
    try {
      const { schoolId, year } = req.params;
      
      // Fetch only metadata here; the full page list is queried once below.
      const [yearbook] = await db.select().from(yearbooks).where(and(
        eq(yearbooks.schoolId, schoolId),
        eq(yearbooks.year, parseInt(year))
      )).limit(1);
      if (!yearbook) {
        return res.status(404).json({ message: "Yearbook not found" });
      }

      const pages = await storage.getYearbookPages(yearbook.id);
      
      // Filter content pages only (exclude front/back covers) and only show published pages for viewers
      const contentPages = pages.filter(page => 
        page.pageType === 'content' && page.status === 'published'
      );
      
      // Generate signed URLs for each page
      const signedPages = contentPages.map(page => ({
        id: page.id,
        pageNumber: page.pageNumber,
        title: page.title,
        signedUrl: `/api/yearbook-page-image/${encodeURIComponent(page.id)}`,
        pageType: page.pageType
      }));

      res.json({
        yearbookId: yearbook.id,
        schoolId: yearbook.schoolId,
        year: yearbook.year,
        title: yearbook.title,
        pages: signedPages
      });
    } catch (error) {
      console.error('Error fetching secure yearbook images:', error);
      res.status(500).json({ message: "Failed to fetch yearbook images" });
    }
  });

  // Public Front Cover - No authentication required
  app.get("/api/yearbooks/:schoolId/:year/front-cover", async (req, res) => {
    try {
      const { schoolId, year } = req.params;
      
      // Cover responses need metadata only, not every page and TOC record.
      const [yearbook] = await db.select().from(yearbooks).where(and(
        eq(yearbooks.schoolId, schoolId),
        eq(yearbooks.year, parseInt(year))
      )).limit(1);
      if (!yearbook) {
        return res.status(404).json({ message: "Yearbook not found" });
      }

      // Front cover is public, no signed URL needed
      res.json({
        frontCoverUrl: yearbook.frontCoverUrl,
        title: yearbook.title,
        year: yearbook.year,
        schoolId: yearbook.schoolId
      });
    } catch (error) {
      console.error('Error fetching front cover:', error);
      res.status(500).json({ message: "Failed to fetch front cover" });
    }
  });

  // Get payment history for a viewer
  app.get("/api/payment-history/:userId", requireAuth, async (req: any, res) => {
    const { userId } = req.params;
    
    try {
      if (userId !== req.user.id) return res.status(403).json({ message: "You can only view your own payment history" });
      const paymentHistory = await storage.getViewerPaymentHistory(req.user.id);
      res.json(paymentHistory);
    } catch (error) {
      console.error('Error fetching payment history:', error);
      res.status(500).json({ message: "Failed to fetch payment history" });
    }
  });

  // Memories are freely accessible - no secure endpoint needed
  // Yearbook images remain secure with purchase verification

  // Secure endpoint for accreditation documents (super-admin only)

  app.get("/api/secure-image/accreditation/:filename", async (req, res) => {
    try {
      const { filename } = req.params;
      const userId = req.headers['x-user-id'] as string || req.query.userId as string;
      
      console.log(`🔐 Secure accreditation document request: ${filename}, userId: ${userId}`);
      
      if (!userId) {
        console.log('❌ No userId provided for accreditation document access');
        return res.status(401).json({ message: "Authentication required to access accreditation documents" });
      }

      // Get the user to verify permissions
      const user = await storage.getUserById(userId);
      
      if (!user) {
        console.log(`❌ Invalid user ID: ${userId}`);
        return res.status(401).json({ message: "Invalid user" });
      }

      // Only super-admins can access accreditation documents
      if (user.userType !== "super_admin") {
        console.log(`❌ Access denied: ${user.email} (${user.userType}) is not a super-admin`);
        return res.status(403).json({ message: "Access denied. Super-admin privileges required." });
      }

      console.log(`✅ Super-admin access granted: ${user.email}`);
      
      // Serve the accreditation document
      const filePath = path.join(import.meta.dirname, "..", "public", "uploads", "accreditation", filename);
      
      if (!fsSync.existsSync(filePath)) {
        console.log(`❌ Accreditation document not found: ${filePath}`);
        return res.status(404).json({ message: "Accreditation document not found" });
      }

      console.log(`📄 Serving accreditation document: ${filename}`);
      res.sendFile(filePath);
      
    } catch (error) {
      console.error('❌ Error serving accreditation document:', error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.get("/api/secure-image/yearbooks/:directory/:filename", async (req, res) => {
    try {
      const { directory, filename } = req.params;
      const user = await getYearbookImageSessionUser(req, "yearbook_legacy_image_session");
      if (!user) {
        return res.status(401).json({ message: "Authentication required to access images" });
      }
      const userId = user.id;

      // Accept only individual path components. This blocks traversal and prevents
      // wildcard characters from broadening the database lookup.
      const isSafePathComponent = (value: string) =>
        value !== "." &&
        value !== ".." &&
        /^[A-Za-z0-9._-]+$/.test(value);

      if (!isSafePathComponent(directory) || !isSafePathComponent(filename)) {
        return res.status(403).json({ message: "Invalid file path" });
      }

      const uploadsDir = path.join(import.meta.dirname, "..", "public", "uploads", "yearbooks");
      const resolvedUploadsDir = path.resolve(uploadsDir);
      const resolvedPath = path.resolve(uploadsDir, directory, filename);

      if (!resolvedPath.startsWith(resolvedUploadsDir + path.sep)) {
        return res.status(403).json({ message: "Access denied - path outside allowed directory" });
      }

      if (!fsSync.existsSync(resolvedPath)) {
        return res.status(404).json({ message: "Image not found" });
      }

      // Resolve the image in one joined query instead of loading every school,
      // yearbook, and page sequentially. Match the exact requested path suffix.
      let page: typeof yearbookPages.$inferSelect | undefined;
      let yearbook: typeof yearbooks.$inferSelect | undefined;

      if (user.userType === "school" && user.schoolId) {
        const imagePathSuffix = `/${directory}/${filename}`;
        const [match] = await db
          .select({ page: yearbookPages, yearbook: yearbooks })
          .from(yearbookPages)
          .innerJoin(yearbooks, eq(yearbooks.id, yearbookPages.yearbookId))
          .where(and(
            sql`right(${yearbookPages.imageUrl}, length(${imagePathSuffix})) = ${imagePathSuffix}`,
            eq(yearbooks.schoolId, user.schoolId)
          ))
          .limit(1);

        page = match?.page;
        yearbook = match?.yearbook;
      } else if (isRegularUserAccount(user) || isPlatformSuperAdmin(user)) {
        const imagePathSuffix = `/${directory}/${filename}`;
        const [match] = await db
          .select({ page: yearbookPages, yearbook: yearbooks })
          .from(yearbookPages)
          .innerJoin(yearbooks, eq(yearbooks.id, yearbookPages.yearbookId))
          .where(sql`right(${yearbookPages.imageUrl}, length(${imagePathSuffix})) = ${imagePathSuffix}`)
          .limit(1);

        page = match?.page;
        yearbook = match?.yearbook;
      }

      if (!page || !yearbook) {
        return res.status(404).json({ message: "Image not found" });
      }

      // Front covers are publicly accessible to authenticated image requests.
      if (page.pageType === "front_cover") {
        return res.sendFile(resolvedPath);
      }

      if (isPlatformSuperAdmin(user)) {
        return res.sendFile(resolvedPath);
      }

      if (await hasSchoolManagementAccess(user, yearbook.schoolId)) {
        return res.sendFile(resolvedPath);
      }

      if (isRegularUserAccount(user)) {
        const hasAccess = await storage.checkUserYearbookAccess(userId, yearbook.schoolId, yearbook.year);

        if (!hasAccess) {
          return res.status(403).json({
            message: "You must purchase this yearbook to access its pages"
          });
        }

        return await sendWatermarkedYearbookPage(res, resolvedPath, user, yearbook);
      }

      return res.status(403).json({ message: "Access denied" });
    } catch (error) {
      console.error("Error serving yearbook image:", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  });

  // Legacy endpoint for single filename (backward compatibility)
  app.get("/api/secure-image/yearbooks/:filename", async (req, res) => {
    try {
      const { filename } = req.params;
      const user = await getYearbookImageSessionUser(req, "yearbook_legacy_image_session");
      if (!user) {
        return res.status(401).json({ message: "Authentication required to access images" });
      }
      const userId = user.id;

      if (
        filename === "." ||
        filename === ".." ||
        !/^[A-Za-z0-9._-]+$/.test(filename)
      ) {
        return res.status(403).json({ message: "Invalid file path" });
      }

      // Legacy root-level images can be resolved with one joined query.
      // Keep organization accounts scoped to their own yearbooks.
      let match: { page: typeof yearbookPages.$inferSelect; yearbook: typeof yearbooks.$inferSelect } | undefined;

      if (user.userType === "school" && user.schoolId) {
        const [result] = await db
          .select({ page: yearbookPages, yearbook: yearbooks })
          .from(yearbookPages)
          .innerJoin(yearbooks, eq(yearbooks.id, yearbookPages.yearbookId))
          .where(and(
            sql`right(${yearbookPages.imageUrl}, length(${filename})) = ${filename}`,
            eq(yearbooks.schoolId, user.schoolId)
          ))
          .limit(1);
        match = result;
      } else if (isRegularUserAccount(user) || isPlatformSuperAdmin(user)) {
        const [result] = await db
          .select({ page: yearbookPages, yearbook: yearbooks })
          .from(yearbookPages)
          .innerJoin(yearbooks, eq(yearbooks.id, yearbookPages.yearbookId))
          .where(sql`right(${yearbookPages.imageUrl}, length(${filename})) = ${filename}`)
          .limit(1);
        match = result;
      }

      if (!match) {
        return res.status(404).json({ message: "Image not found" });
      }

      const { page, yearbook } = match;
      const filePath = `public/uploads/yearbooks/${filename}`;

      if (page.pageType === "front_cover" || isPlatformSuperAdmin(user)) {
        return await serveSecureFile(res, filePath);
      }

      if (await hasSchoolManagementAccess(user, yearbook.schoolId)) {
        return await serveSecureFile(res, filePath);
      }

      if (isRegularUserAccount(user)) {
        const hasAccess = await storage.checkUserYearbookAccess(userId, yearbook.schoolId, yearbook.year);

        if (!hasAccess) {
          return res.status(403).json({
            message: "You must purchase this yearbook to access its pages"
          });
        }

        return await sendWatermarkedYearbookPage(res, filePath, user, yearbook);
      }

      return res.status(403).json({ message: "Access denied" });
    } catch (error) {
      console.error("Error serving secure yearbook image:", error);
      return res.status(500).json({ message: "Failed to serve image" });
    }
  });

  // Helper function to serve files securely
  async function serveSecureFile(res: any, filePath: string) {
    const fsSync = await import('fs');
    
    const fullPath = path.resolve(filePath);
    console.log(`📁 Serving secure file: ${fullPath}`);
    
    // Verify file exists and is within uploads directory (security check)
    if (!fsSync.existsSync(fullPath) || !fullPath.includes('uploads')) {
      console.log(`❌ File not found or not in uploads: ${fullPath}`);
      return res.status(404).json({ message: "File not found" });
    }
    
    // Set appropriate headers
    const ext = path.extname(fullPath).toLowerCase();
    const mimeTypes: { [key: string]: string } = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg', 
      '.png': 'image/png',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.mp4': 'video/mp4',
      '.mov': 'video/quicktime',
      '.avi': 'video/x-msvideo'
    };
    
    const mimeType = mimeTypes[ext] || 'application/octet-stream';
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'private, max-age=3600'); // Cache for 1 hour
    
    console.log(`✅ Serving file with mime type: ${mimeType}`);
    
    // Stream the file
    const stream = fsSync.createReadStream(fullPath);
    stream.pipe(res);
    
    stream.on('error', (error) => {
      console.error('❌ File stream error:', error);
      if (!res.headersSent) {
        res.status(500).json({ message: "Failed to read file" });
      }
    });
  }

  // Payment & Sales History endpoints
  app.get("/api/schools/:schoolId/payment-history", async (req, res) => {
    try {
      const { schoolId } = req.params;
      
      // Authentication check
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      
      if (!user || !(await hasSchoolManagementAccess(user, schoolId, ["owner", "admin"]))) {
        return res.status(403).json({ message: "Organization owner/admin privileges required" });
      }

      // Get school's year purchases (what they paid for)
      const purchases = await storage.getYearPurchasesBySchool(schoolId);
      
      // Filter only purchased years (excluding admin-unlocked) and format for display
      const paymentHistory = purchases
        .filter(p => p.purchased && !p.unlockedByAdmin)
        .map(p => ({
          id: p.id,
          year: p.year,
          amount: parseFloat(p.price || "0"),
          currency: "LEGACY_BASE", // Legacy stored price; displayed as its naira equivalent
          date: p.purchaseDate,
          type: "purchase",
          description: `Year ${p.year} Access`,
          reference: p.paymentReference
        }))
        .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

      res.json(paymentHistory);
    } catch (error) {
      console.error("Error fetching payment history:", error);
      res.status(500).json({ message: "Failed to fetch payment history" });
    }
  });

  app.get("/api/schools/:schoolId/sales-history", async (req, res) => {
    try {
      const { schoolId } = req.params;
      
      // Authentication check
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: "Authentication required" });
      }

      const userId = authHeader.substring(7);
      const user = await storage.getUser(userId);
      
      if (!user || !(await hasSchoolManagementAccess(user, schoolId, ["owner", "admin"]))) {
        return res.status(403).json({ message: "Organization owner/admin privileges required" });
      }

      // Get payment records where this school received revenue
      const allPayments = await storage.getPaymentRecordsBySchool(schoolId);
      
      // Format sales for display
      const salesHistory = allPayments
        .filter(p => p.status === 'success' && p.schoolAmount)
        .map(p => ({
          id: p.id,
          amount: (p.schoolAmount || 0) / 100, // Convert from kobo to naira
          platformAmount: (p.platformAmount || 0) / 100,
          totalAmount: (p.amount || 0) / 100,
          currency: "NGN", // Paystack payments are in Nigerian Naira
          date: p.createdAt,
          type: "sale",
          description: "Yearbook Access Sale",
          reference: p.reference,
          buyerEmail: p.email,
          splitStatus: p.splitStatus
        }))
        .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

      res.json(salesHistory);
    } catch (error) {
      console.error("Error fetching sales history:", error);
      res.status(500).json({ message: "Failed to fetch sales history" });
    }
  });

  // Test email endpoint
  app.post("/api/test-email", async (req, res) => {
    try {
      const { to } = req.body;
      
      if (!to) {
        return res.status(400).json({ message: "Email recipient (to) is required" });
      }

      const htmlContent = createTestEmail();

      const result = await sendEmail(
        to,
        "Yearbuk Email System Test",
        htmlContent
      );

      if (result.success) {
        res.json({ 
          success: true, 
          message: "Test email sent successfully",
          recipient: to
        });
      } else {
        res.status(500).json({ 
          success: false, 
          message: "Failed to send test email",
          error: result.error
        });
      }
    } catch (error) {
      console.error("Test email endpoint error:", error);
      res.status(500).json({ 
        success: false, 
        message: "Internal server error",
        error: error instanceof Error ? error.message : "Unknown error"
      });
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
