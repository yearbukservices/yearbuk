import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, json, jsonb, integer, numeric, boolean, date, bigint, PgTableWithColumns, uniqueIndex, index, check } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { VIEWER_YEAR_PRICE } from "./constants";

export const users: PgTableWithColumns<any> = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
  userType: text("user_type").notNull(), // Legacy compatibility field; every human account represents a User
  role: text("role").notNull().default("user"), // Global platform role; organization roles belong to memberships
  firstName: text("first_name").notNull(),
  middleName: text("middle_name"), // Optional
  lastName: text("last_name").notNull(),
  fullName: text("full_name").notNull(), // Computed from firstName + middleName + lastName
  dateOfBirth: date("date_of_birth").notNull(),
  email: text("email"),
  phoneNumber: text("phone_number"), // Format: (country code)(number)
  preferredCurrency: text("preferred_currency").default("NGN"), // Yearbuk display currency is Nigerian Naira
  profileImage: text("profile_image"),
  schoolId: varchar("school_id").references((): any => schools.id), // For school admin users
  isEmailVerified: boolean("is_email_verified").default(false),
  emailVerificationToken: text("email_verification_token"),
  emailVerificationTokenExpiresAt: timestamp("email_verification_token_expires_at", { withTimezone: true }),
  verificationReminder7SentAt: timestamp("verification_reminder_7_sent_at", { withTimezone: true }),
  verificationReminder14SentAt: timestamp("verification_reminder_14_sent_at", { withTimezone: true }),
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false), // Require email 2FA at login
  authVersion: integer("auth_version").notNull().default(0), // Increment to invalidate all existing sessions
  twoFactorCode: text("two_factor_code"), // Hashed 6-digit code for 2FA
  twoFactorCodeExpiresAt: timestamp("two_factor_code_expires_at", { withTimezone: true }), // 2FA code expiry (5 minutes)
  twoFactorCodeSentAt: timestamp("two_factor_code_sent_at", { withTimezone: true }), // Last time 2FA code was sent (for cooldown)
  twoFactorCodePurpose: text("two_factor_code_purpose"), // login, settings_enable, or settings_disable
  lastUsernameChange: timestamp("last_username_change", { withTimezone: true }), // Track when username was last changed (for 14-day restriction)
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const recentSearches = pgTable("recent_searches", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references((): any => users.id).notNull(),
  searchType: text("search_type").notNull(),
  targetId: varchar("target_id").notNull(),
  targetUsername: text("target_username").notNull(),
  targetLabel: text("target_label").notNull(),
  targetImage: text("target_image"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  userCreatedIdx: index("recent_searches_user_created_idx").on(table.userId, table.createdAt),
}));

export const schools: PgTableWithColumns<any> = pgTable("schools", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").references((): any => organizations.id), // Canonical organization link; legacy school data retained during migration
  organizationType: text("organization_type").notNull().default("secondary_school"), // Legacy registration category retained for compatibility
  username: text("username").notNull().unique(),
  name: text("name").notNull(),
  address: text("address"),
  country: text("country").notNull(),
  state: text("state"),
  city: text("city").notNull(),
  email: text("email").notNull(),
  phoneNumber: text("phone_number").notNull(), // School phone number
  website: text("website"), // School website (optional)
  yearFounded: integer("year_founded").notNull(),
  registrationNumber: text("registration_number"), // School registration/license number
  accreditationDocument: text("accreditation_document"), // Path to uploaded accreditation document
  accreditationCloudinaryId: text("accreditation_cloudinary_id"), // Cloudinary public ID for accreditation
  logo: text("logo"), // Path to uploaded school logo (1:1 aspect ratio)
  logoCloudinaryId: text("logo_cloudinary_id"), // Cloudinary public ID for logo
  approvalStatus: text("approval_status").notNull().default("pending"), // 'pending', 'approved', 'rejected'
  isEmailVerified: boolean("is_email_verified").default(false), // Email verification status
  emailVerificationToken: text("email_verification_token"), // Token for email verification
  emailVerificationTokenExpiresAt: timestamp("email_verification_token_expires_at", { withTimezone: true }), // Token expiry
  verificationReminder7SentAt: timestamp("verification_reminder_7_sent_at", { withTimezone: true }),
  verificationReminder14SentAt: timestamp("verification_reminder_14_sent_at", { withTimezone: true }),
  activationCode: varchar("activation_code", { length: 12 }), // Alphanumeric code for approved schools
  approvedBy: varchar("approved_by").references((): any => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  rejectionReason: text("rejection_reason"),
  tempAdminCredentials: json("temp_admin_credentials"), // Temporary storage for admin credentials until approval
  // Paystack revenue sharing fields
  paystackSubaccountCode: text("paystack_subaccount_code"), // Paystack subaccount code for revenue sharing
  bankAccountNumber: text("bank_account_number"), // School's bank account number
  bankCode: text("bank_code"), // Bank code for the school's account
  subaccountStatus: text("subaccount_status").default("pending"), // 'pending', 'active', 'failed'
  revenueSharePercentage: integer("revenue_share_percentage").default(95), // Fixed organization share for new publication sales
  lastBankAccountChange: timestamp("last_bank_account_change", { withTimezone: true }), // Track when bank account was last changed (for 30-day restriction)
  lastSchoolNameChange: timestamp("last_school_name_change", { withTimezone: true }), // Track when school name was last changed (for 30-day restriction)
  // School profile fields
  coverPhoto: text("cover_photo"), // Cover photo for school profile page
  coverPhotoCloudinaryId: text("cover_photo_cloudinary_id"), // Cloudinary public ID for cover photo
  motto: text("motto"), // School motto/slogan
  aboutDescription: text("about_description"), // About the school description for profile page
  deletedAt: timestamp("deleted_at", { withTimezone: true }), // Soft deletion preserves buyer-facing publication history
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});


 
// Organization foundation. Legacy school records remain during the staged migration
// so existing yearbook, payment, and moderation workflows continue to function.
export const organizations = pgTable("organizations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  slug: text("slug").notNull().unique(),
  organizationType: text("organization_type").notNull().default("other"),
  name: text("name").notNull(),
  description: text("description"),
  website: text("website"),
  email: text("email").notNull(),
  phoneNumber: text("phone_number"),
  country: text("country").notNull(),
  state: text("state"),
  city: text("city").notNull(),
  address: text("address"),
  yearFounded: integer("year_founded"),
  registrationNumber: text("registration_number"),
  verificationDocumentId: text("verification_document_id"),
  logo: text("logo"),
  coverPhoto: text("cover_photo"),
  profileFieldTemplates: jsonb("profile_field_templates").$type<Array<{ id: string; name: string; fields: Array<{ id: string; label: string; type: "short-text" | "long-text"; required: boolean }> }>>().notNull().default([]),
  approvalStatus: text("approval_status").notNull().default("pending"),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  approvedBy: varchar("approved_by").references(() => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdBy: varchar("created_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const organizationMemberships = pgTable("organization_memberships", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").references(() => organizations.id).notNull(),
  userId: varchar("user_id").references(() => users.id).notNull(),
  role: text("role").notNull().default("member"),
  status: text("status").notNull().default("pending"),
  verificationStatus: text("verification_status").notNull().default("unverified"),
  joinedAt: timestamp("joined_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  userOrganizationUnique: uniqueIndex("organization_memberships_user_org_unique").on(table.organizationId, table.userId),
  userStatusRoleIdx: index("organization_memberships_user_status_role_idx").on(table.userId, table.status, table.role),
  organizationStatusRoleIdx: index("organization_memberships_org_status_role_idx").on(table.organizationId, table.status, table.role),
}));

// Relationship records are independent of a person's User account. Requests
// support both user-initiated applications and organization-initiated invitations.
export const organizationAffiliationRequests = pgTable("organization_affiliation_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").references(() => organizations.id).notNull(),
  userId: varchar("user_id").references(() => users.id).notNull(),
  relationshipType: text("relationship_type").notNull(), // student | alumni
  initiatedBy: text("initiated_by").notNull().default("user"), // user | organization
  admissionYear: integer("admission_year"),
  graduationYear: integer("graduation_year"),
  expectedGraduationYear: integer("expected_graduation_year"),
  didNotGraduate: boolean("did_not_graduate").notNull().default(false),
  currentClass: text("current_class"),
  customDetails: jsonb("custom_details").$type<Record<string, unknown>>().notNull().default({}),
  status: text("status").notNull().default("pending"), // pending | awaiting_school_approval | approved | rejected | cancelled
  reviewedBy: varchar("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewNotes: text("review_notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  oneOpenRelationshipUnique: uniqueIndex("organization_affiliation_requests_one_open_pair_type_unique")
    .on(table.organizationId, table.userId, table.relationshipType)
    .where(sql`${table.status} in ('pending', 'awaiting_school_approval')`),
  userStatusInitiatedIdx: index("organization_affiliation_requests_user_status_initiated_idx")
    .on(table.userId, table.status, table.initiatedBy, table.createdAt),
  organizationStatusTypeIdx: index("organization_affiliation_requests_org_status_type_idx")
    .on(table.organizationId, table.status, table.relationshipType, table.createdAt),
}));

// Approved affiliations are durable relationship records. Active uniqueness is
// scoped by Organization, User, and relationship type; the Member limit is global.
export const organizationAffiliations = pgTable("organization_affiliations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").references(() => organizations.id).notNull(),
  userId: varchar("user_id").references(() => users.id).notNull(),
  relationshipType: text("relationship_type").notNull(), // student | alumni
  admissionYear: integer("admission_year"),
  graduationYear: integer("graduation_year"),
  expectedGraduationYear: integer("expected_graduation_year"),
  didNotGraduate: boolean("did_not_graduate").notNull().default(false),
  currentClass: text("current_class"),
  customDetails: jsonb("custom_details").$type<Record<string, unknown>>().notNull().default({}),
  status: text("status").notNull().default("active"), // active | removed
  verifiedBy: varchar("verified_by").references(() => users.id),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  sourceRequestId: varchar("source_request_id").references(() => organizationAffiliationRequests.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  activeOrganizationUserRelationshipUnique: uniqueIndex("organization_affiliations_active_org_user_type_unique")
    .on(table.organizationId, table.userId, table.relationshipType)
    .where(sql`${table.status} = 'active'`),
  oneActiveStudentPerUserUnique: uniqueIndex("organization_affiliations_one_active_student_per_user_unique")
    .on(table.userId)
    .where(sql`${table.status} = 'active' and ${table.relationshipType} = 'student'`),
  userStatusTypeIdx: index("organization_affiliations_user_status_type_idx")
    .on(table.userId, table.status, table.relationshipType),
  organizationStatusTypeIdx: index("organization_affiliations_org_status_type_idx")
    .on(table.organizationId, table.status, table.relationshipType),
  sourceRequestIdx: index("organization_affiliations_source_request_idx")
    .on(table.sourceRequestId)
    .where(sql`${table.sourceRequestId} is not null`),
}));



// Community groups unify cohorts, classes, batches, streams, platoons and
// interest groups without treating every group as an organization.
export const communityGroups = pgTable("community_groups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationId: varchar("organization_id").references(() => organizations.id),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  groupType: text("group_type").notNull().default("community"),
  description: text("description"),
  metadata: json("metadata").$type<Record<string, unknown>>().default({}), // Flexible cohort-specific fields such as NYSC batch, stream, state or platoon
  visibility: text("visibility").notNull().default("private"), // public, members, private
  approvalStatus: text("approval_status").notNull().default("pending"), // draft, pending, approved, rejected
  isOfficial: boolean("is_official").notNull().default(false), // Set only after organization approval
  startDate: timestamp("start_date", { withTimezone: true }),
  endDate: timestamp("end_date", { withTimezone: true }),
  createdBy: varchar("created_by").references(() => users.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  organizationSlugUnique: uniqueIndex("community_groups_org_slug_unique")
    .on(table.organizationId, table.slug)
    .where(sql`${table.organizationId} is not null`),
  creatorSlugUnique: uniqueIndex("community_groups_creator_slug_unique")
    .on(table.createdBy, table.slug)
    .where(sql`${table.organizationId} is null`),
}));

export const communityGroupMemberships = pgTable("community_group_memberships", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  groupId: varchar("group_id").references(() => communityGroups.id).notNull(),
  userId: varchar("user_id").references(() => users.id).notNull(),
  role: text("role").notNull().default("member"),
  status: text("status").notNull().default("pending"), // pending, active, rejected, removed
  verificationStatus: text("verification_status").notNull().default("unverified"),
  joinedAt: timestamp("joined_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  groupUserUnique: uniqueIndex("community_group_memberships_group_user_unique").on(table.groupId, table.userId),
}));

// Organization-managed publication slots. Each slot is independent of its year,
// so organizations can publish multiple books in the same year or without a year.
export const organizationBooks = pgTable("organization_books", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").references(() => schools.id).notNull(),
  bookType: text("book_type").notNull(), // yearbook | yearbuk | other
  category: text("category"), // magazine | newsletter | journal | anniversary | event | special_edition | custom
  customCategory: text("custom_category"),
  title: text("title").notNull(),
  publicationYear: integer("publication_year"),
  yearbookId: varchar("yearbook_id").references(() => yearbooks.id),
  fileUrl: text("file_url"),
  filePublicId: text("file_public_id"),
  fileName: text("file_name"),
  mimeType: text("mime_type"),
  builderContent: jsonb("builder_content").$type<Record<string, unknown>>(),
  publishedContent: jsonb("published_content").$type<Record<string, unknown>>(),
  profileResponses: jsonb("profile_responses").$type<Record<string, Record<string, string>>>().notNull().default({}),
  status: text("status").notNull().default("draft"),
  isAvailableForSale: boolean("is_available_for_sale").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: varchar("created_by").references(() => users.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

// Retained legacy records: no active API or UI creates/reads these; storage only cleans them up when related accounts or schools are deleted.
export const alumniRequests = pgTable("alumni_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id).notNull(),
  schoolId: varchar("school_id").references(() => schools.id).notNull(),
  fullName: text("full_name").notNull(),
  admissionYear: text("admission_year").notNull(),
  graduationYear: text("graduation_year").notNull(),
  postHeld: text("post_held"),
  studentName: text("student_name"),
  studentAdmissionYear: text("student_admission_year"),
  additionalInfo: text("additional_info"),
  status: text("status").notNull().default("pending"), // 'pending', 'approved', 'denied'
  reviewedBy: varchar("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewNotes: text("review_notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

// Yearbook tables
export const yearbooks = pgTable("yearbooks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").references(() => schools.id).notNull(),
  year: integer("year").notNull(),
  title: text("title").notNull(),
  isPublished: boolean("is_published").default(false),
  isInitialized: boolean("is_initialized").default(false),
  isFree: boolean("is_free").default(false), // Whether yearbook is free for all viewers
  freePreviewPages: integer("free_preview_pages").notNull().default(2), // Number of readable interior pages available before purchase (1 or 2)
  frontCoverUrl: text("front_cover_url"),
  backCoverUrl: text("back_cover_url"),
  draftFrontCoverUrl: text("draft_front_cover_url"), // Draft version of front cover
  draftBackCoverUrl: text("draft_back_cover_url"), // Draft version of back cover
  draftFrontCoverCloudinaryId: text("draft_front_cover_cloudinary_id"), // Cloudinary ID for draft front cover
  draftBackCoverCloudinaryId: text("draft_back_cover_cloudinary_id"), // Cloudinary ID for draft back cover
  orientation: text("orientation"), // 'portrait', 'landscape', null (not selected)
  uploadType: text("upload_type"), // 'image', 'pdf', null (not selected)
  detectedAspectRatio: text("detected_aspect_ratio"), // Auto-detected aspect ratio from front cover (e.g., "3/4", "9/16")
  price: numeric("price", { precision: 12, scale: 2 }), // NGN amount in naira
  lastPriceIncrease: timestamp("last_price_increase", { withTimezone: true }), // Track when price was last increased (for 30-day cooldown)
  hasUnsavedDrafts: boolean("has_unsaved_drafts").default(false), // Track if there are unsaved draft changes
  lastDraftSaved: timestamp("last_draft_saved", { withTimezone: true }), // Last time draft was manually saved
  lastAutoSaved: timestamp("last_auto_saved", { withTimezone: true }), // Last time draft was auto-saved
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
}, (table) => ({
  schoolYearIdx: index("yearbooks_school_year_idx")
    .on(table.schoolId, table.year),
}));

export const yearbookPriceHistory = pgTable("yearbook_price_history", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  yearbookId: varchar("yearbook_id").references(() => yearbooks.id).notNull(),
  oldPrice: numeric("old_price", { precision: 12, scale: 2 }).notNull(),
  newPrice: numeric("new_price", { precision: 12, scale: 2 }).notNull(),
  changedBy: varchar("changed_by").references(() => users.id).notNull(),
  changedAt: timestamp("changed_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  yearbookChangedIdx: index("yearbook_price_history_yearbook_changed_idx").on(table.yearbookId, table.changedAt),
}));

export const yearbookPages = pgTable("yearbook_pages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  yearbookId: varchar("yearbook_id").references(() => yearbooks.id).notNull(),
  pageNumber: integer("page_number").notNull(),
  draftOrder: integer("draft_order"), // Order in draft mode (can differ from pageNumber)
  title: text("title").notNull(),
  imageUrl: text("image_url").notNull(),
  cloudinaryPublicId: text("cloudinary_public_id"), // Cloudinary public ID for transformation
  pageType: text("page_type").notNull(), // 'front_cover', 'back_cover', 'content'
  status: text("status").notNull().default("published"), // 'published', 'draft', 'draft_deleted'
  pdfUploadBatchId: varchar("pdf_upload_batch_id"), // Track pages from same PDF upload
  isDraft: boolean("is_draft").default(false), // Deprecated - use status instead
  publishedPageId: varchar("published_page_id"), // Reference to published version if this is a draft
  originalPageId: varchar("original_page_id"), // Original page ID when creating a draft edit
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  yearbookPageOrderIdx: index("yearbook_pages_yearbook_page_order_idx")
    .on(table.yearbookId, table.pageNumber),
}));

export const tableOfContents = pgTable("table_of_contents", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  yearbookId: varchar("yearbook_id").references(() => yearbooks.id).notNull(),
  title: text("title").notNull(),
  pageNumber: integer("page_number").notNull(),
  isDraft: boolean("is_draft").default(false), // True if this is a draft version not yet published
  publishedTocId: varchar("published_toc_id"), // Reference to published version if this is a draft
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  yearbookTocOrderIdx: index("table_of_contents_yearbook_page_order_idx")
    .on(table.yearbookId, table.pageNumber),
}));

// Retained legacy records for safe cleanup; the badge workflow and all badge APIs have been retired.
export const alumniBadges = pgTable("alumni_badges", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id).notNull(),
  alumniRequestId: varchar("alumni_request_id").references(() => alumniRequests.id), // Link to alumni request for sync deletion
  school: text("school").notNull(), // name of the school
  fullName: text("full_name").notNull(), // full name of the alumni
  graduationYear: text("graduation_year").notNull(),
  admissionYear: text("admission_year").notNull(),
  status: text("status").notNull().default("pending"), // 'verified', 'pending'
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const notifications = pgTable("notifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id).notNull(),
  type: text("type").notNull(), // 'alumni_approved', 'alumni_denied', 'yearbook_purchase', 'upload_approved', 'system_announcement', 'upload_code_created'
  title: text("title").notNull(),
  message: text("message").notNull(),
  isRead: boolean("is_read").default(false),
  relatedId: varchar("related_id"), // ID of related entity (alumni request, yearbook purchase, upload, etc.)
  link: text("link"), // Direct link for the notification (e.g., '/alumni/uploads')
  uploadCode: text("upload_code"), // Upload code for upload_code_created notifications
  expiresAt: timestamp("expires_at", { withTimezone: true }), // Expiration timestamp for upload codes
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  userReadCreatedIdx: index("notifications_user_read_created_idx").on(table.userId, table.isRead, table.createdAt),
}));






export const yearPurchases = pgTable("year_purchases", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").references(() => schools.id).notNull(),
  year: integer("year").notNull(), // e.g., 2024
  purchased: boolean("purchased").default(false),
  purchaseDate: timestamp("purchase_date", { withTimezone: true }),
  price: numeric("price", { precision: 12, scale: 2 }), // NGN amount in naira; zero means free
  paymentReference: text("payment_reference"), // Reference to payment record
  unlockedByAdmin: boolean("unlocked_by_admin").default(false), // True if unlocked by admin, false if purchased
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const cartItems = pgTable("cart_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id).notNull(),
  itemType: text("item_type").notNull().default("yearbook"), // yearbook | year | other
  schoolId: varchar("school_id").references(() => schools.id), // Organization associated with the publication
  organizationBookId: varchar("organization_book_id").references(() => organizationBooks.id),
  year: integer("year"), // Publication year
  quantity: integer("quantity").default(1),
  price: text("price").default(VIEWER_YEAR_PRICE.toString()),
  orientation: text("orientation"), // 'portrait', 'landscape' - for yearbooks only
  uploadType: text("upload_type"), // 'image', 'pdf' - for yearbooks only
  addedAt: timestamp("added_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  userAddedIdx: index("cart_items_user_added_idx").on(table.userId, table.addedAt),
  schoolIdx: index("cart_items_school_idx").on(table.schoolId),
  userPublicationIdx: index("cart_items_user_publication_idx")
    .on(table.userId, table.organizationBookId)
    .where(sql`${table.organizationBookId} is not null`),
}));

export const publicUploadLinks = pgTable("public_upload_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").references(() => schools.id).notNull(),
  year: integer("year").notNull(),
  category: text("category").notNull(), // 'graduation', 'sports', 'arts', 'field_trips', 'academic', 'others'
  linkCode: varchar("link_code", { length: 19 }).notNull().unique(), // Plain text format: XXXX-XXXX-XXXX-XXXX (visible to school only)
  hashedCode: text("hashed_code").notNull(), // Bcrypt hash for secure verification
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  isActive: boolean("is_active").default(true),
  maxUploads: integer("max_uploads").default(50), // Limit uploads per link
  currentUploads: integer("current_uploads").default(0),
  createdBy: varchar("created_by").references(() => users.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  schoolCreatedIdx: index("public_upload_links_school_created_idx").on(table.schoolId, table.createdAt),
}));

export const memories = pgTable("memories", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").references(() => schools.id).notNull(),
  title: text("title").notNull(),
  description: text("description"),
  imageUrl: text("image_url").notNull(),
  cloudinaryPublicId: text("cloudinary_public_id"), // Cloudinary public ID for transformation
  mediaType: text("media_type").notNull().default('image'), // Only 'image' supported
  eventDate: text("event_date").notNull(),
  year: integer("year").notNull(), // Changed from academicYear to year
  category: text("category"), // 'graduation', 'sports', 'arts', 'field_trips', 'academic', 'others'
  tags: json("tags").$type<string[]>(),
  status: text("status").notNull().default("approved"), // 'pending', 'approved', 'rejected'
  uploadedBy: text("uploaded_by"), // For guest uploads - name of person who uploaded
  userId: varchar("user_id").references(() => users.id), // Logged-in user who uploaded (nullable)
  publicUploadLinkId: varchar("public_upload_link_id").references(() => publicUploadLinks.id), // Link to public upload if applicable
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  schoolCreatedIdx: index("memories_school_created_idx").on(table.schoolId, table.createdAt),
  userCreatedIdx: index("memories_user_created_idx")
    .on(table.userId, table.createdAt)
    .where(sql`${table.userId} is not null`),
}));

// Retained historical request blocks for cleanup only; no new blocks are created.
export const alumniRequestBlocks = pgTable("alumni_request_blocks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id).notNull(),
  schoolId: varchar("school_id").references(() => schools.id).notNull(),
  blockedUntil: timestamp("blocked_until", { withTimezone: true }).notNull(),
  reason: text("reason").notNull(), // 'badge_deleted'
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const adminLogs = pgTable("admin_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  adminUserId: varchar("admin_user_id").references(() => users.id).notNull(),
  action: text("action").notNull(), // 'deleted_school', 'approved_alumni', 'blocked_user', etc.
  targetType: text("target_type").notNull(), // 'user', 'school', 'alumni_badge'
  targetId: varchar("target_id").notNull(), // ID of the affected entity
  details: json("details").$type<Record<string, any>>(), // Additional action details
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const paymentRecords = pgTable("payment_records", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  reference: text("reference").notNull().unique(),
  email: text("email").notNull(),
  amount: bigint("amount", { mode: "number" }).notNull(), // Amount in kobo (smallest currency unit)
  userId: varchar("user_id").references(() => users.id).notNull(),
  status: text("status").notNull().default("pending"), // 'pending', 'success', 'failed'
  cartItems: text("cart_items").notNull(), // JSON string of cart items
  paystackData: text("paystack_data"), // JSON string of Paystack response data
  // Revenue sharing fields
  schoolId: varchar("school_id").references(() => schools.id), // School involved in the transaction
  splitCode: text("split_code"), // Paystack split code used for revenue sharing
  subaccountCode: text("subaccount_code"), // Paystack subaccount used for this transaction
  platformAmount: bigint("platform_amount", { mode: "number" }), // Platform's share in kobo
  schoolAmount: bigint("school_amount", { mode: "number" }), // School's share in kobo
  splitStatus: text("split_status").default("pending"), // 'pending', 'completed', 'failed'
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  userCreatedIdx: index("payment_records_user_created_idx").on(table.userId, table.createdAt),
  schoolStatusCreatedIdx: index("payment_records_school_status_created_idx")
    .on(table.schoolId, table.status, table.createdAt)
    .where(sql`${table.schoolId} is not null`),
}));

export const yearbookCodes = pgTable("yearbook_codes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  organizationBookId: varchar("organization_book_id").references(() => organizationBooks.id).notNull(),
  code: varchar("code", { length: 14 }).notNull().unique(),
  createdBy: varchar("created_by").references(() => users.id).notNull(),
  isUsed: boolean("is_used").notNull().default(false),
  usedBy: varchar("used_by").references(() => users.id),
  usedAt: timestamp("used_at", { withTimezone: true }),
  disabledAt: timestamp("disabled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  publicationCreatedIdx: index("yearbook_codes_publication_created_idx").on(table.organizationBookId, table.createdAt),
}));

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  createdAt: true,
  fullName: true, // This will be computed from firstName + middleName + lastName
  isEmailVerified: true, // Set programmatically
  emailVerificationToken: true, // Set programmatically
}).extend({
  phoneNumber: z.string().regex(/^\([1-9]\d{0,3}\)\d{4,15}$/, "Phone number must be in format (country code)(number)").optional(),
});


export const insertOrganizationSchema = createInsertSchema(organizations).omit({
  id: true,
  createdAt: true,
});

export const insertOrganizationMembershipSchema = createInsertSchema(organizationMemberships).omit({
  id: true,
  createdAt: true,
});

export const insertCommunityGroupSchema = createInsertSchema(communityGroups).omit({
  id: true,
  createdAt: true,
}).extend({
  groupType: z.enum(["community", "cohort", "class", "batch", "stream", "platoon", "cds", "ppa", "interest"]).default("community"),
  visibility: z.enum(["public", "members", "private"]).default("private"),
  approvalStatus: z.enum(["draft", "pending", "approved", "rejected"]).default("pending"),
  metadata: z.record(z.unknown()).default({}),
});

export const insertCommunityGroupMembershipSchema = createInsertSchema(communityGroupMemberships).omit({
  id: true,
  createdAt: true,
}).extend({
  role: z.enum(["owner", "admin", "moderator", "member"]).default("member"),
  status: z.enum(["pending", "active", "rejected", "removed"]).default("pending"),
  verificationStatus: z.enum(["unverified", "pending", "verified"]).default("unverified"),
});

export const insertSchoolSchema = createInsertSchema(schools).omit({
  id: true,
  createdAt: true,
});


export const insertMemorySchema = createInsertSchema(memories).omit({
  id: true,
  createdAt: true,
}).extend({
  category: z.enum(['graduation', 'sports', 'arts', 'field_trips', 'academic', 'others']).optional(),
  mediaType: z.literal('image'),
});


export const insertRecentSearchSchema = createInsertSchema(recentSearches).omit({
  id: true,
  createdAt: true,
}).extend({
  searchType: z.enum(["school", "user"]),
  targetUsername: z.string().min(1).max(100),
  targetLabel: z.string().min(1).max(200),
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;


export type InsertOrganization = z.infer<typeof insertOrganizationSchema>;
export type Organization = typeof organizations.$inferSelect;
export type InsertOrganizationMembership = z.infer<typeof insertOrganizationMembershipSchema>;
export type OrganizationMembership = typeof organizationMemberships.$inferSelect;

export type InsertCommunityGroup = z.infer<typeof insertCommunityGroupSchema>;
export type CommunityGroup = typeof communityGroups.$inferSelect;
export type InsertCommunityGroupMembership = z.infer<typeof insertCommunityGroupMembershipSchema>;
export type CommunityGroupMembership = typeof communityGroupMemberships.$inferSelect;
export type InsertSchool = z.infer<typeof insertSchoolSchema>;
export type School = typeof schools.$inferSelect;
export type InsertMemory = z.infer<typeof insertMemorySchema>;
export type Memory = typeof memories.$inferSelect;

export type InsertNotification = z.infer<typeof insertNotificationSchema>;
export type Notification = typeof notifications.$inferSelect;
export const insertYearPurchaseSchema = createInsertSchema(yearPurchases).omit({
  id: true,
  createdAt: true,
});

export const insertCartItemSchema = createInsertSchema(cartItems).omit({
  id: true,
  addedAt: true,
});


export const insertPaymentRecordSchema = createInsertSchema(paymentRecords).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertYearbookCodeSchema = createInsertSchema(yearbookCodes).omit({
  id: true,
  createdAt: true,
  usedAt: true,
});

export const insertPublicUploadLinkSchema = createInsertSchema(publicUploadLinks).omit({
  id: true,
  createdAt: true,
  currentUploads: true,
}).extend({
  category: z.enum(['graduation', 'sports', 'arts', 'field_trips', 'academic', 'others']),
  expiresAt: z.date(),
});

export type InsertYearPurchase = z.infer<typeof insertYearPurchaseSchema>;
export type YearPurchase = typeof yearPurchases.$inferSelect;
export type InsertPublicationEntitlement = z.infer<typeof insertPublicationEntitlementSchema>;
export type PublicationEntitlement = typeof publicationEntitlements.$inferSelect;
export type ViewerYearPurchase = PublicationEntitlement & {
  schoolId?: string;
  year?: number;
  purchased?: boolean;
  purchaseDate?: Date | null;
  price?: string | null;
  paymentReference?: string | null;
  school?: any;
  publicationType?: string;
  bookTitle?: string;
  yearbookId?: string | null;
  publicationYear?: number;
};
export type InsertViewerYearPurchase = InsertPublicationEntitlement & Partial<Pick<ViewerYearPurchase,
  "schoolId" | "year" | "purchased" | "purchaseDate" | "price" | "paymentReference"
>>;
export type InsertCartItem = z.infer<typeof insertCartItemSchema>;
export type CartItem = typeof cartItems.$inferSelect;
export type InsertAdminLog = z.infer<typeof insertAdminLogSchema>;
export type AdminLog = typeof adminLogs.$inferSelect;
export type InsertPaymentRecord = z.infer<typeof insertPaymentRecordSchema>;
export type PaymentRecord = typeof paymentRecords.$inferSelect;
export type InsertYearbookCode = z.infer<typeof insertYearbookCodeSchema>;
export type YearbookCode = typeof yearbookCodes.$inferSelect;
export type InsertPublicUploadLink = z.infer<typeof insertPublicUploadLinkSchema>;
export type PublicUploadLink = typeof publicUploadLinks.$inferSelect;

// Yearbook schema exports
export const insertOrganizationBookSchema = createInsertSchema(organizationBooks).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const insertYearbookSchema = createInsertSchema(yearbooks).omit({
  id: true,
  createdAt: true,
  publishedAt: true,
});

export const insertYearbookPageSchema = createInsertSchema(yearbookPages).omit({
  id: true,
  createdAt: true,
});

export const insertYearbookPriceHistorySchema = createInsertSchema(yearbookPriceHistory).omit({
  id: true,
  changedAt: true,
});

export const insertTableOfContentsSchema = createInsertSchema(tableOfContents).omit({
  id: true,
  createdAt: true,
});

// School gallery images for display in the school profile gallery wheel
export const schoolGalleryImages = pgTable("school_gallery_images", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").references(() => schools.id).notNull(),
  imageUrl: text("image_url").notNull(),
  title: text("title"),
  description: text("description"),
  displayOrder: integer("display_order").default(0), // For ordering images in gallery
  isActive: boolean("is_active").default(true), // Allow hiding images without deleting
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  schoolCreatedIdx: index("school_gallery_images_school_created_idx").on(table.schoolId, table.createdAt),
}));

export const insertSchoolGalleryImageSchema = createInsertSchema(schoolGalleryImages).omit({
  id: true,
  createdAt: true,
});

// Login activity tracking for security
export const loginActivity = pgTable("login_activity", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"), // Browser and OS information
  deviceType: text("device_type"), // 'desktop', 'mobile', 'tablet'
  browser: text("browser"), // Browser name
  os: text("os"), // Operating system
  city: text("city"), // Approximate location city
  region: text("region"), // State/region
  country: text("country"), // Country
  loginStatus: text("login_status").notNull().default("success"), // 'success', 'failed'
  failureReason: text("failure_reason"), // Reason for failed login
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  userCreatedIdx: index("login_activity_user_created_idx").on(table.userId, table.createdAt),
}));

export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id).notNull(),
  token: text("token").notNull().unique(), // Hashed token for security
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const photoTags = pgTable("photo_tags", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  memoryId: varchar("memory_id").references(() => memories.id).notNull(),
  taggedUserId: varchar("tagged_user_id").references(() => users.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
}, (table) => ({
  memoryIdx: index("photo_tags_memory_idx").on(table.memoryId),
  taggedUserIdx: index("photo_tags_tagged_user_idx").on(table.taggedUserId),
}));

export const insertLoginActivitySchema = createInsertSchema(loginActivity).omit({
  id: true,
  createdAt: true,
});

export const insertPasswordResetTokenSchema = createInsertSchema(passwordResetTokens).omit({
  id: true,
  createdAt: true,
});

export const insertPhotoTagSchema = createInsertSchema(photoTags).omit({
  id: true,
  createdAt: true,
});

export type InsertRecentSearch = z.infer<typeof insertRecentSearchSchema>;
export type RecentSearch = typeof recentSearches.$inferSelect;

export type InsertPhotoTag = z.infer<typeof insertPhotoTagSchema>;
export type PhotoTag = typeof photoTags.$inferSelect;

export type InsertOrganizationBook = z.infer<typeof insertOrganizationBookSchema>;
export type OrganizationBook = typeof organizationBooks.$inferSelect;
export type InsertYearbook = z.infer<typeof insertYearbookSchema>;
export type Yearbook = typeof yearbooks.$inferSelect;
export type InsertYearbookPage = z.infer<typeof insertYearbookPageSchema>;
export type YearbookPage = typeof yearbookPages.$inferSelect;
export type InsertYearbookPriceHistory = z.infer<typeof insertYearbookPriceHistorySchema>;
export type YearbookPriceHistory = typeof yearbookPriceHistory.$inferSelect;
export type InsertTableOfContents = z.infer<typeof insertTableOfContentsSchema>;
export type TableOfContentsItem = typeof tableOfContents.$inferSelect;
export type InsertSchoolGalleryImage = z.infer<typeof insertSchoolGalleryImageSchema>;
export type SchoolGalleryImage = typeof schoolGalleryImages.$inferSelect;
export type InsertLoginActivity = z.infer<typeof insertLoginActivitySchema>;
export type LoginActivity = typeof loginActivity.$inferSelect;
export type InsertPasswordResetToken = z.infer<typeof insertPasswordResetTokenSchema>;
export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;


// Durable retry queue for Cloudinary assets that could not be deleted immediately.
// Rows survive process restarts and are drained by the server background worker.
export const cloudinaryCleanupQueue = pgTable("cloudinary_cleanup_queue", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  publicId: text("public_id").notNull(),
  resourceType: text("resource_type").notNull().default("image"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  assetUnique: uniqueIndex("cloudinary_cleanup_asset_unique").on(table.publicId, table.resourceType),
  dueIndex: index("cloudinary_cleanup_due_idx").on(table.nextAttemptAt, table.lockedAt),
}));


// Publication commerce records reuse payment_records as the transaction header.
// One row per publication purchased within a Paystack checkout. This is the
// purchase ledger; a separate purchases table would duplicate this record.
export const publicationTransactionItems = pgTable("publication_transaction_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  paymentRecordId: varchar("payment_record_id").references(() => paymentRecords.id).notNull(),
  organizationBookId: varchar("organization_book_id").references(() => organizationBooks.id).notNull(),
  amountKobo: bigint("amount_kobo", { mode: "number" }).notNull(),
  refundedAt: timestamp("refunded_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  transactionPublicationUnique: uniqueIndex("publication_transaction_items_unique").on(table.paymentRecordId, table.organizationBookId),
  publicationIdx: index("publication_transaction_items_publication_idx").on(table.organizationBookId),
}));

// One entitlement row is the sole source of a user's access to a publication.
// The source is either a verified payment item or a redeemed access code.
export const publicationEntitlements = pgTable("publication_entitlements", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").references(() => users.id).notNull(),
  organizationBookId: varchar("organization_book_id").references(() => organizationBooks.id).notNull(),
  transactionItemId: varchar("transaction_item_id").references(() => publicationTransactionItems.id),
  accessCodeId: varchar("access_code_id").references(() => yearbookCodes.id),
  grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revocationReason: text("revocation_reason"),
}, (table) => ({
  sourceCheck: check("publication_entitlements_source_check", sql`(${table.transactionItemId} IS NOT NULL AND ${table.accessCodeId} IS NULL) OR (${table.transactionItemId} IS NULL AND ${table.accessCodeId} IS NOT NULL)`),
  activeUserPublicationUnique: uniqueIndex("publication_entitlements_active_user_publication_unique")
    .on(table.userId, table.organizationBookId)
    .where(sql`${table.revokedAt} IS NULL`),
  userIdx: index("publication_entitlements_user_idx").on(table.userId, table.grantedAt),
}));

export const insertPublicationEntitlementSchema = createInsertSchema(publicationEntitlements).omit({
  id: true,
  grantedAt: true,
});

export const publisherAgreementVersions = pgTable("publisher_agreement_versions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  version: text("version").notNull().unique(),
  terms: text("terms").notNull(),
  contentHash: text("content_hash").notNull(),
  isActive: boolean("is_active").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  oneActiveVersion: uniqueIndex("publisher_agreement_one_active_version_unique")
    .on(table.isActive)
    .where(sql`${table.isActive} = true`),
}));

export const publisherAgreementAcceptances = pgTable("publisher_agreement_acceptances", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  schoolId: varchar("school_id").references(() => schools.id).notNull(),
  acceptedBy: varchar("accepted_by").references(() => users.id).notNull(),
  agreementVersionId: varchar("agreement_version_id").references(() => publisherAgreementVersions.id).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
}, (table) => ({
  organizationVersionUnique: uniqueIndex("publisher_agreement_acceptance_org_version_unique")
    .on(table.schoolId, table.agreementVersionId),
}));

export type PublicationTransactionItem = typeof publicationTransactionItems.$inferSelect;
export type InsertPublicationTransactionItem = typeof publicationTransactionItems.$inferInsert;
export type PublisherAgreementVersion = typeof publisherAgreementVersions.$inferSelect;
export type PublisherAgreementAcceptance = typeof publisherAgreementAcceptances.$inferSelect;
