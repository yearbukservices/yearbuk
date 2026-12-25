import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Cropper from "react-easy-crop";
import ImageCropDialog from "@/components/ImageCropDialog";
import LoadingSplash from "@/components/LoadingSplash";
import { ViewerDashboardLayout } from "@/components/ViewerDashboardLayout";
import { useLocation, useRoute } from "wouter";
import { queryClient } from "@/lib/queryClient";
import { Layers3, Image, CalendarDays, Users, UserRound, Images, Type, ChevronDown, ChevronRight, Plus, Monitor, Smartphone, Eye, Save, Globe2, Settings2, LayoutTemplate, Sparkles, GraduationCap, FolderOpen, FileText, Trash2, Pencil, X, Check, ArrowLeft, Menu, GripVertical, Library, Instagram, MessageCircle, Music2, Ghost, Facebook, Mail } from "lucide-react";

type SectionKey = "cover" | "sessions" | "groups" | "members" | "gallery" | "intro";
type ContentKind = "folder" | "user" | "memory" | "image" | "text";
type ProfileField = { id: string; label: string; type: "short-text" | "long-text" | "date"; templateFieldId?: string };
type ProfileTemplate = { id: string; name: string; fields: ProfileField[] };
type ContentNode = { id: string; name: string; kind: ContentKind; folderType?: "class" | "graduating-set"; children: ContentNode[]; description?: string; imageUrl?: string | null; graduatingSetLabel?: string; graduatingSetDescription?: string; graduatingSetFooter?: string; sourceId?: string; subtitle?: string; source?: "uploaded" | "connected"; instagram?: string; whatsapp?: string; tiktok?: string; snapchat?: string; facebook?: string; email?: string; autobiography?: string; graduationImageUrl?: string | null; profileFields?: ProfileField[] };

const starterSections: Array<{ id: SectionKey; label: string; detail: string; icon: typeof Image }> = [
  { id: "cover", label: "Featured cover", detail: "Main image and introduction", icon: Image },
  { id: "sessions", label: "Sessions", detail: "Academic or event years", icon: CalendarDays },
  { id: "groups", label: "Content structure", detail: "Your folders, people, and memories", icon: Layers3 },
  { id: "members", label: "People", detail: "Member directory and profiles", icon: Users },
  { id: "gallery", label: "Photo gallery", detail: "Albums and shared memories", icon: Images },
  { id: "intro", label: "Introduction", detail: "Text and welcome message", icon: Type },
];

const initialContent: ContentNode[] = [];

type FeaturedMemory = { id: string; title: string; imageUrl?: string | null; eventDate?: string | null; year?: string | number | null; category?: string | null; description?: string | null };
type FeaturedSlide = { id: string; imageUrl: string; title: string; memory?: FeaturedMemory | null };

type ProfileInlineEditorProps = {
  fields: ProfileField[];
  profileNodeId: string;
  schoolId: string;
  bookId: string;
  workspaceUser: any;
  initialAnswers: Record<string, string>;
  darkMode: boolean;
  onSaved: (answers: Record<string, string>) => void;
  onAnswersChange: (answers: Record<string, string>) => void;
};

const EMPTY_PROFILE_ANSWERS: Record<string, string> = {};

function formatProfileDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return value;
  const ordinal = day % 100 >= 11 && day % 100 <= 13 ? "th" : day % 10 === 1 ? "st" : day % 10 === 2 ? "nd" : day % 10 === 3 ? "rd" : "th";
  const monthName = date.toLocaleDateString("en-US", { month: "long" });
  return day + ordinal + " of " + monthName + ", " + year;
}

function parseProfileDate(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return formatProfileDate(trimmed) === trimmed ? null : trimmed;
  const match = /^([A-Za-z]+)\\s+(\\d{1,2}),\\s*(\\d{4})$/.exec(trimmed);
  if (!match) return null;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime()) || date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) !== trimmed) return null;
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

const ProfileInlineEditor = React.memo(function ProfileInlineEditor({
  fields, profileNodeId, schoolId, bookId, workspaceUser, initialAnswers, darkMode, onSaved, onAnswersChange,
}: ProfileInlineEditorProps) {
  const answerInputs = useRef<Record<string, HTMLInputElement | HTMLTextAreaElement | null>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    for (const field of fields) {
      const input = answerInputs.current[field.id];
      if (input) input.value = initialAnswers[field.id] ?? "";
    }
    setMessage("");
  }, [profileNodeId, initialAnswers, fields]);

  const collectAnswers = () => Object.fromEntries(fields.map((field) => [field.id, answerInputs.current[field.id]?.value ?? ""]));
  const save = async () => {
    if (saving || !workspaceUser?.id) return;
    const answers = collectAnswers();
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/schools/" + encodeURIComponent(schoolId) + "/books/" + encodeURIComponent(bookId) + "/profile-responses/organization", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + workspaceUser.id,
          ...(workspaceUser.authVersion !== undefined ? { "X-Auth-Version": String(workspaceUser.authVersion) } : {}),
        },
        body: JSON.stringify({ profileNodeId, answers }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Could not save this member's profile.");
      const savedAnswers = payload.answers || answers;
      for (const field of fields) {
        const input = answerInputs.current[field.id];
        if (input) input.value = savedAnswers[field.id] ?? "";
      }
      onSaved(savedAnswers);
      setMessage("Saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save this member's profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {fields.map((field) => (
        <label key={field.id} className="block space-y-2">
          <span className="block">
            <span className={"font-serif text-sm font-semibold uppercase tracking-wider " + (darkMode ? "text-white" : "text-slate-800")}>{field.label}</span>
            <span aria-hidden="true" className="mt-2 block space-y-1">
              <span className={"block h-px w-full bg-gradient-to-r " + (darkMode ? "from-blue-300/55 via-blue-300/15 to-transparent" : "from-blue-700/45 via-slate-300/70 to-transparent")} />
              <span className={"block h-px w-9 " + (darkMode ? "bg-blue-300/55" : "bg-blue-700/45")} />
            </span>
          </span>
          {field.type === "long-text" ? (
            <textarea ref={(element) => { answerInputs.current[field.id] = element; }} onChange={() => onAnswersChange(collectAnswers())} onBlur={() => void save()} defaultValue={initialAnswers[field.id] ?? ""} rows={3} maxLength={5000} placeholder={"Enter " + field.label.toLowerCase()} style={{ colorScheme: darkMode ? "dark" : "light", color: darkMode ? "#ffffff" : "#0f172a", backgroundColor: darkMode ? "rgba(255,255,255,0.04)" : "#ffffff", borderColor: darkMode ? "rgba(147,197,253,0.2)" : "#94a3b8", WebkitTextFillColor: darkMode ? "#ffffff" : "#0f172a" }} className={"w-full resize-y rounded-lg border px-3 py-2.5 text-sm leading-relaxed outline-none focus:border-blue-400/60 " + (darkMode ? "border-blue-300/20 bg-white/[0.04] text-white placeholder:text-white/40 focus:bg-white/[0.06]" : "!border-slate-400 !bg-white !text-slate-900 shadow-sm placeholder:!text-slate-400 hover:!border-slate-500 focus:!border-blue-600 focus:!bg-white focus:!ring-2 focus:!ring-blue-600/15")} />
          ) : field.type === "date" ? (
            <input type="date" ref={(element) => { answerInputs.current[field.id] = element; }} onChange={() => onAnswersChange(collectAnswers())} onBlur={() => void save()} defaultValue={initialAnswers[field.id] ?? ""} aria-label={field.label} style={{ colorScheme: darkMode ? "dark" : "light", color: darkMode ? "#ffffff" : "#0f172a", backgroundColor: darkMode ? "rgba(255,255,255,0.04)" : "#ffffff", borderColor: darkMode ? "rgba(147,197,253,0.2)" : "#94a3b8", WebkitTextFillColor: darkMode ? "#ffffff" : "#0f172a" }} className={"block min-h-[44px] w-full cursor-pointer rounded-lg border px-3 py-2.5 text-sm leading-relaxed outline-none focus:border-blue-400/60 " + (darkMode ? "border-blue-300/20 bg-white/[0.04] text-white" : "!border-slate-400 !bg-white !text-slate-900 shadow-sm hover:!border-slate-500 focus:!border-blue-600 focus:!ring-2 focus:!ring-blue-600/15")} />
          ) : (
            <input ref={(element) => { answerInputs.current[field.id] = element; }} onChange={() => onAnswersChange(collectAnswers())} onBlur={() => void save()} defaultValue={initialAnswers[field.id] ?? ""} maxLength={240} placeholder={"Enter " + field.label.toLowerCase()} style={{ colorScheme: darkMode ? "dark" : "light", color: darkMode ? "#ffffff" : "#0f172a", backgroundColor: darkMode ? "rgba(255,255,255,0.04)" : "#ffffff", borderColor: darkMode ? "rgba(147,197,253,0.2)" : "#94a3b8", WebkitTextFillColor: darkMode ? "#ffffff" : "#0f172a" }} className={"w-full rounded-lg border px-3 py-2.5 text-sm leading-relaxed outline-none focus:border-blue-400/60 " + (darkMode ? "border-blue-300/20 bg-white/[0.04] text-white placeholder:text-white/40 focus:bg-white/[0.06]" : "!border-slate-400 !bg-white !text-slate-900 shadow-sm placeholder:!text-slate-400 hover:!border-slate-500 focus:!border-blue-600 focus:!bg-white focus:!ring-2 focus:!ring-blue-600/15")} />
          )}
        </label>
      ))}
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={saving} className="rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40">{saving ? "Saving…" : "Save profile"}</button>
        {message && <p role="status" className={"text-[11px] " + (message === "Saved." ? "text-emerald-300" : "text-red-300")}>{message}</p>}
      </div>
    </div>
  );
});

function findNode(nodes: ContentNode[], id: string): ContentNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = findNode(node.children, id);
    if (nested) return nested;
  }
  return undefined;
}

function findParentFolderId(nodes: ContentNode[], id: string, parentId: string | null = null): string | null {
  for (const node of nodes) {
    if (node.id === id) return parentId;
    const nested = findParentFolderId(node.children, id, node.kind === "folder" ? node.id : parentId);
    if (nested !== null) return nested;
  }
  return null;
}

function isWithinGraduatingSet(nodes: ContentNode[], id: string, inherited = false): boolean {
  for (const node of nodes) {
    const inside = inherited || (node.kind === "folder" && node.folderType === "graduating-set");
    if (node.id === id) return inside;
    if (isWithinGraduatingSet(node.children, id, inside)) return true;
  }
  return false;
}
function findGraduatingSetForNode(nodes: ContentNode[], id: string, inherited: ContentNode | null = null): ContentNode | undefined {
  for (const node of nodes) {
    const activeSet = node.kind === "folder" && node.folderType === "graduating-set" ? node : inherited;
    if (node.id === id) return activeSet || undefined;
    const nested = findGraduatingSetForNode(node.children, id, activeSet);
    if (nested) return nested;
  }
  return undefined;
}

function updateTree(nodes: ContentNode[], id: string, update: (node: ContentNode) => ContentNode): ContentNode[] {
  return nodes.map((node) => node.id === id ? update(node) : { ...node, children: updateTree(node.children, id, update) });
}

function removeFromTree(nodes: ContentNode[], id: string): ContentNode[] {
  return nodes.filter((node) => node.id !== id).map((node) => ({ ...node, children: removeFromTree(node.children, id) }));
}

function hasInvalidProfileFields(nodes: ContentNode[]): boolean {
  return nodes.some((node) => {
    const fields = node.profileFields || [];
    const labels = fields.map((field) => field.label.trim().toLowerCase());
    return fields.some((field) => !field.label.trim()) || new Set(labels).size !== labels.length || hasInvalidProfileFields(node.children);
  });
}

function initializeIndividualProfileFields(nodes: ContentNode[], inheritedSet: ContentNode | null = null): ContentNode[] {
  return nodes.map((node) => {
    const activeSet = node.kind === "folder" && node.folderType === "graduating-set" ? node : inheritedSet;
    if (node.kind === "user" && activeSet && !Array.isArray(node.profileFields)) {
      return { ...node, profileFields: (activeSet.profileFields || []).map((field) => ({ ...field })), children: initializeIndividualProfileFields(node.children, activeSet) };
    }
    return { ...node, children: initializeIndividualProfileFields(node.children, activeSet) };
  });
}

function addToFolder(nodes: ContentNode[], parentId: string | null, child: ContentNode): ContentNode[] {
  if (!parentId) return [...nodes, child];
  return nodes.map((node) => node.id === parentId
    ? { ...node, children: [...node.children, child] }
    : { ...node, children: addToFolder(node.children, parentId, child) });
}

function kindLabel(kind: ContentKind, folderType?: ContentNode["folderType"]) {
  return kind === "folder" ? (folderType === "graduating-set" ? "Graduating Set" : "Group") : kind === "user" ? "" : kind === "memory" ? "Memory" : kind === "image" ? "Image" : "Text content";
}

function kindIcon(kind: ContentKind) {
  return kind === "folder" ? GraduationCap : kind === "user" ? UserRound : kind === "memory" || kind === "image" ? Images : FileText;
}

export default function YearbookBuilder() {
  const [routeMatch, routeParams] = useRoute("/yearbook-builder/:schoolId/:bookId");
  const [publicRouteMatch, publicRouteParams] = useRoute("/yearbuk/:schoolId/:bookId");
  const isPublicRoute = Boolean(publicRouteMatch);
  const [, setLocation] = useLocation();
  const activeRouteParams = isPublicRoute ? publicRouteParams : routeParams;
  const schoolId = activeRouteParams?.schoolId || "";
  const bookId = activeRouteParams?.bookId || "";
  const builderViewStateKey = `yearbuk-builder-view:${schoolId}:${bookId}`;
  const [builderLoaded, setBuilderLoaded] = useState(false);
  const [builderLoading, setBuilderLoading] = useState(true);
  const [builderError, setBuilderError] = useState("");
  const [builderSaveState, setBuilderSaveState] = useState<"ready" | "saving" | "saved" | "error">("ready");
  const [published, setPublished] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [bookTitle, setBookTitle] = useState("Yearbuk");
  const [organizationName, setOrganizationName] = useState("Organization");
  const [organizationLogo, setOrganizationLogo] = useState("");
  const savedSnapshotRef = useRef("");
  const publishedSnapshotRef = useRef("");
  const saveInFlightRef = useRef(false);
  const [hasUnpublishedChanges, setHasUnpublishedChanges] = useState(false);
  const [selected, setSelected] = useState<SectionKey>(() => {
    if (isPublicRoute) return "cover";
    try {
      const saved = JSON.parse(localStorage.getItem(builderViewStateKey) || "null");
      return ["cover", "sessions", "groups", "members", "gallery", "intro"].includes(saved?.selected) ? saved.selected : "cover";
    } catch { return "cover"; }
  });
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");
  const previewDarkMode = true;
  const graduatingTitleContainerRef = useRef<HTMLDivElement>(null);
  const [graduatingTitleFontSize, setGraduatingTitleFontSize] = useState(16);
  const [content, setContent] = useState<ContentNode[]>(initialContent);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(() => {
    if (isPublicRoute) return null;
    try {
      const saved = JSON.parse(localStorage.getItem(builderViewStateKey) || "null");
      return typeof saved?.selectedNodeId === "string" ? saved.selectedNodeId : null;
    } catch { return null; }
  });
  const [imageLightboxUrl, setImageLightboxUrl] = useState<string | null>(null);
  const [imageLightboxVisible, setImageLightboxVisible] = useState(false);
  const imageLightboxCloseTimerRef = useRef<number | null>(null);
  const openImageLightbox = (url: string) => {
    if (imageLightboxCloseTimerRef.current !== null) window.clearTimeout(imageLightboxCloseTimerRef.current);
    setImageLightboxUrl(url);
    setImageLightboxVisible(false);
    window.requestAnimationFrame(() => setImageLightboxVisible(true));
  };
  const closeImageLightbox = () => {
    setImageLightboxVisible(false);
    if (imageLightboxCloseTimerRef.current !== null) window.clearTimeout(imageLightboxCloseTimerRef.current);
    imageLightboxCloseTimerRef.current = window.setTimeout(() => {
      setImageLightboxUrl(null);
      imageLightboxCloseTimerRef.current = null;
    }, 180);
  };
  useEffect(() => {
    if (!imageLightboxUrl) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeImageLightbox();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [imageLightboxUrl]);
  const [profileTab, setProfileTab] = useState<"contact" | "autobiography">("contact");
  const [profileContentVisible, setProfileContentVisible] = useState(true);
  const profileTabTimerRef = useRef<number | null>(null);
  const changeProfileTab = (nextTab: "contact" | "autobiography") => {
    if (nextTab === profileTab && profileContentVisible) return;
    if (profileTabTimerRef.current !== null) window.clearTimeout(profileTabTimerRef.current);
    setProfileContentVisible(false);
    profileTabTimerRef.current = window.setTimeout(() => {
      setProfileTab(nextTab);
      window.requestAnimationFrame(() => setProfileContentVisible(true));
      profileTabTimerRef.current = null;
    }, 85);
  };
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileTemplates, setProfileTemplates] = useState<ProfileTemplate[]>([]);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [templateEditing, setTemplateEditing] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [templateName, setTemplateName] = useState("");
  const [templateFields, setTemplateFields] = useState<ProfileField[]>([]);
  const [templateFieldLabel, setTemplateFieldLabel] = useState("");
  const [templateFieldType, setTemplateFieldType] = useState<"short-text" | "long-text" | "date">("short-text");
  const [templateSaving, setTemplateSaving] = useState(false);
  const [templateError, setTemplateError] = useState("");
  const [profileResponses, setProfileResponses] = useState<Record<string, Record<string, string>>>({});
  const profileResponsesRef = useRef<Record<string, Record<string, string>>>({});
  const [setFieldLabel, setSetFieldLabel] = useState("");
  const [setFieldType, setSetFieldType] = useState<"short-text" | "long-text" | "date">("short-text");

  useEffect(() => () => {
    if (profileTabTimerRef.current !== null) window.clearTimeout(profileTabTimerRef.current);
  }, []);
  const [expandedIds, setExpandedIds] = useState<string[]>(() => {
    if (isPublicRoute) return ["junior", "jss1", "senior", "staff"];
    try {
      const saved = JSON.parse(localStorage.getItem(builderViewStateKey) || "null");
      return Array.isArray(saved?.expandedIds) ? saved.expandedIds.filter((id: unknown): id is string => typeof id === "string") : ["junior", "jss1", "senior", "staff"];
    } catch { return ["junior", "jss1", "senior", "staff"]; }
  });
  const [draggedTopLevelFolderId, setDraggedTopLevelFolderId] = useState<string | null>(null);
  const [newKind, setNewKind] = useState<ContentKind>("folder");
  const [newFolderType, setNewFolderType] = useState<"class" | "graduating-set">("class");
  const [newName, setNewName] = useState("");
  const [graduatingSetCropFile, setGraduatingSetCropFile] = useState<File | null>(null);
  const [studentGraduationCropFile, setStudentGraduationCropFile] = useState<File | null>(null);
  const [contentDialogKind, setContentDialogKind] = useState<"user" | "memory" | "image" | null>(null);
  const [contentDialogMode, setContentDialogMode] = useState<"upload" | "connect">("upload");
  const [addParentId, setAddParentId] = useState<string | null>(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [workspaceUser] = useState<any>(() => { try { return JSON.parse(localStorage.getItem("user") || "null"); } catch { return null; } });
  const isOrganizationAccount = workspaceUser?.userType === "school" || workspaceUser?.userType === "organization";
  const [librarySaving, setLibrarySaving] = useState(false);
  const [librarySaved, setLibrarySaved] = useState(false);
  const [librarySaveFailed, setLibrarySaveFailed] = useState(false);

  useEffect(() => {
    if (!isPublicRoute || !workspaceUser?.id || isOrganizationAccount || !bookId) return;
    let active = true;
    fetch(`/api/library/${encodeURIComponent(workspaceUser.id)}`)
      .then((response) => response.ok ? response.json() : [])
      .then((items) => {
        if (active && Array.isArray(items)) {
          setLibrarySaved(items.some((item: any) => item.organizationBookId === bookId));
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [isPublicRoute, workspaceUser?.id, bookId]);

  const handleSaveToLibrary = async () => {
    if (!workspaceUser?.id || librarySaving || librarySaved) return;
    setLibrarySaving(true);
    setLibrarySaveFailed(false);
    try {
      const response = await fetch("/api/library/yearbuks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${workspaceUser.id}`,
          ...(workspaceUser.authVersion !== undefined ? { "X-Auth-Version": String(workspaceUser.authVersion) } : {}),
        },
        body: JSON.stringify({ schoolId, bookId }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Could not save this Yearbuk.");
      await queryClient.invalidateQueries({ queryKey: ["/api/library", workspaceUser.id] });
      setLibrarySaved(true);
    } catch {
      setLibrarySaveFailed(true);
    } finally {
      setLibrarySaving(false);
    }
  };
  const [personName, setPersonName] = useState("");
  const [personRole, setPersonRole] = useState("");
  const [personDescription, setPersonDescription] = useState("");
  const [personImagePreview, setPersonImagePreview] = useState("");
  const [personCropSource, setPersonCropSource] = useState("");
  const [personCrop, setPersonCrop] = useState({ x: 0, y: 0 });
  const [personCropZoom, setPersonCropZoom] = useState(1);
  const [personCroppedArea, setPersonCroppedArea] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [userSearch, setUserSearch] = useState("");
  const [userResults, setUserResults] = useState<any[]>([]);
  const [chosenUser, setChosenUser] = useState<any>(null);
  const [memoryResults, setMemoryResults] = useState<any[]>([]);
  const [chosenMemory, setChosenMemory] = useState<any>(null);
  const [memoryTitle, setMemoryTitle] = useState("");
  const [memoryDescription, setMemoryDescription] = useState("");
  const [memoryDate, setMemoryDate] = useState(new Date().toISOString().slice(0, 10));
  const [memoryCategory, setMemoryCategory] = useState("others");
  const [memoryImageFile, setMemoryImageFile] = useState<File | null>(null);
  const [memoryImagePreview, setMemoryImagePreview] = useState("");
  const [imageItemPreview, setImageItemPreview] = useState("");
  const [imageItemName, setImageItemName] = useState("Image");
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [featuredSlides, setFeaturedSlides] = useState<FeaturedSlide[]>([]);
  const [featuredSlideIndex, setFeaturedSlideIndex] = useState(0);
  const [featuredAddDialogOpen, setFeaturedAddDialogOpen] = useState(false);
  const [featuredCropFile, setFeaturedCropFile] = useState<File | null>(null);
  const [featuredMemoryDialogOpen, setFeaturedMemoryDialogOpen] = useState(false);
  const [featuredMemorySearch, setFeaturedMemorySearch] = useState("");
  const [featuredMemoryResults, setFeaturedMemoryResults] = useState<FeaturedMemory[]>([]);
  const [featuredMemoryLoading, setFeaturedMemoryLoading] = useState(false);
  const [featuredMemoryError, setFeaturedMemoryError] = useState("");
  const [featuredTitle, setFeaturedTitle] = useState("A year worth remembering");
  const [featuredTitleFont, setFeaturedTitleFont] = useState("Georgia, serif");
  const [featuredFontMenuOpen, setFeaturedFontMenuOpen] = useState(false);
  const [featuredTitleColor, setFeaturedTitleColor] = useState("#ffffff");
  const [featuredDescription, setFeaturedDescription] = useState("Your organization's defining moments, people, and stories belong here.");
  const [introEyebrow, setIntroEyebrow] = useState("Digital yearbook");
  const [introHeading, setIntroHeading] = useState("Our people. Our stories.");

  useEffect(() => {
    let cancelled = false;
    const loadBuilder = async () => {
      if ((!isPublicRoute && !routeMatch) || !schoolId || !bookId || (!isPublicRoute && !workspaceUser?.id)) {
        setBuilderError(isPublicRoute ? "This Yearbuk could not be identified." : "This Yearbuk workspace could not be identified. Open it from your organization's Books page.");
        setBuilderLoading(false);
        return;
      }
      setBuilderLoading(true);
      try {
        const endpoint = isPublicRoute
          ? `/api/schools/${encodeURIComponent(schoolId)}/books/${encodeURIComponent(bookId)}/public`
          : `/api/schools/${encodeURIComponent(schoolId)}/books/${encodeURIComponent(bookId)}/builder`;
        const response = await fetch(endpoint, {
          headers: isPublicRoute ? {} : {
            Authorization: `Bearer ${workspaceUser.id}`,
            ...(workspaceUser.authVersion !== undefined ? { "X-Auth-Version": String(workspaceUser.authVersion) } : {}),
          },
          cache: "no-store",
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.message || "Could not open this Yearbuk.");
        if (cancelled) return;
        if (!isPublicRoute && payload.book?.bookType !== "yearbuk") throw new Error("This publication is not an interactive Yearbuk.");
        const saved = payload.builderContent || {};
        const loadedDocument = {
          content: Array.isArray(saved.content) ? saved.content : [],
          featuredSlides: Array.isArray(saved.featuredSlides) ? saved.featuredSlides.filter((slide: any) => slide && typeof slide.imageUrl === "string").slice(0, 10) as FeaturedSlide[] : (typeof saved.featuredImage === "string" && saved.featuredImage ? [{ id: "legacy-featured-upload", imageUrl: saved.featuredImage, title: "Featured image" }] : saved.selectedMemory?.imageUrl ? [{ id: "legacy-featured-memory", imageUrl: saved.selectedMemory.imageUrl, title: saved.selectedMemory.title || "Featured memory", memory: saved.selectedMemory as FeaturedMemory }] : []),
          featuredTitle: typeof saved.featuredTitle === "string" ? saved.featuredTitle : payload.book.title || "A year worth remembering",
          featuredTitleFont: typeof saved.featuredTitleFont === "string" ? saved.featuredTitleFont : "Georgia, serif",
          featuredTitleColor: typeof saved.featuredTitleColor === "string" ? saved.featuredTitleColor : "#ffffff",
          featuredDescription: typeof saved.featuredDescription === "string" ? saved.featuredDescription : payload.book.description || "",
          introEyebrow: typeof saved.introEyebrow === "string" ? saved.introEyebrow : "Digital yearbook",
          introHeading: typeof saved.introHeading === "string" ? saved.introHeading : "Our people. Our stories.",
        };
        savedSnapshotRef.current = JSON.stringify(loadedDocument);
        const publishedDocument = payload.publishedContent && typeof payload.publishedContent === "object" ? { ...payload.publishedContent } : null;
        if (publishedDocument) delete (publishedDocument as any).profileResponses;
        publishedSnapshotRef.current = publishedDocument ? JSON.stringify(publishedDocument) : "";
        setBookTitle(payload.book.title || "Yearbuk");
        setPublished(payload.book.status === "published");
        setOrganizationName(payload.organization?.name || "Organization");
        setOrganizationLogo(payload.organization?.logo || "");
        setProfileTemplates(Array.isArray(payload.organization?.profileFieldTemplates) ? payload.organization.profileFieldTemplates : []);
        const loadedProfileResponses = payload.profileResponses && typeof payload.profileResponses === "object" ? payload.profileResponses : {};
        profileResponsesRef.current = loadedProfileResponses;
        setProfileResponses(loadedProfileResponses);
        setContent(isPublicRoute ? loadedDocument.content : initializeIndividualProfileFields(loadedDocument.content));
        setFeaturedSlides(loadedDocument.featuredSlides);
        setFeaturedSlideIndex(0);
        setFeaturedTitle(loadedDocument.featuredTitle);
        setFeaturedTitleFont(loadedDocument.featuredTitleFont);
        setFeaturedTitleColor(loadedDocument.featuredTitleColor);
        setFeaturedDescription(loadedDocument.featuredDescription);
        setIntroEyebrow(loadedDocument.introEyebrow);
        setIntroHeading(loadedDocument.introHeading);
        setBuilderLoaded(true);
        setBuilderSaveState("saved");
      } catch (error) {
        if (!cancelled) setBuilderError(error instanceof Error ? error.message : "Could not load this Yearbuk.");
      } finally {
        if (!cancelled) setBuilderLoading(false);
      }
    };
    void loadBuilder();
    return () => { cancelled = true; };
  }, [routeMatch, publicRouteMatch, isPublicRoute, schoolId, bookId, workspaceUser]);

  const saveBuilder = useCallback(async () => {
    if (!builderLoaded || !schoolId || !bookId || !workspaceUser?.id || saveInFlightRef.current) return;
    if (hasInvalidProfileFields(content)) {
      setBuilderError("Every profile field needs a name, and field names must be unique within a Graduating Set.");
      setBuilderSaveState("error");
      return;
    }
    const builderDocument = { content, featuredSlides, featuredTitle, featuredTitleFont, featuredTitleColor, featuredDescription, introEyebrow, introHeading };
    const snapshot = JSON.stringify(builderDocument);
    saveInFlightRef.current = true;
    setBuilderSaveState("saving");
    setBuilderError("");
    try {
      const response = await fetch(`/api/schools/${encodeURIComponent(schoolId)}/books/${encodeURIComponent(bookId)}/builder`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${workspaceUser.id}`,
          ...(workspaceUser.authVersion !== undefined ? { "X-Auth-Version": String(workspaceUser.authVersion) } : {}),
        },
        body: JSON.stringify({ builderContent: builderDocument, profileResponses: profileResponsesRef.current }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Could not save this Yearbuk.");
      savedSnapshotRef.current = snapshot;
      setBuilderSaveState("saved");
    } catch (error) {
      setBuilderSaveState("error");
      setBuilderError(error instanceof Error ? error.message : "Could not save this Yearbuk.");
    } finally {
      saveInFlightRef.current = false;
    }
  }, [builderLoaded, schoolId, bookId, workspaceUser, content, featuredSlides, featuredTitle, featuredTitleFont, featuredTitleColor, featuredDescription, introEyebrow, introHeading]);

  const handlePublish = async () => {
    if (!builderLoaded || !schoolId || !bookId || !workspaceUser?.id || publishing || builderSaveState === "saving") return;
    setPublishing(true);
    setBuilderError("");
    try {
      await saveBuilder();
      const currentSnapshot = JSON.stringify({ content, featuredSlides, featuredTitle, featuredTitleFont, featuredTitleColor, featuredDescription, introEyebrow, introHeading });
      if (savedSnapshotRef.current !== currentSnapshot) throw new Error("Your latest changes have not been saved yet. Please try publishing again.");
      const response = await fetch(`/api/schools/${encodeURIComponent(schoolId)}/books/${encodeURIComponent(bookId)}/publish`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${workspaceUser.id}`,
          ...(workspaceUser.authVersion !== undefined ? { "X-Auth-Version": String(workspaceUser.authVersion) } : {}),
        },
        body: JSON.stringify({ published: true }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Could not publish this Yearbuk.");
      publishedSnapshotRef.current = currentSnapshot;
      setPublished(true);
      setHasUnpublishedChanges(false);
    } catch (error) {
      setBuilderError(error instanceof Error ? error.message : "Could not publish this Yearbuk.");
    } finally {
      setPublishing(false);
    }
  };

  const handleUnpublish = async () => {
    if (!builderLoaded || !schoolId || !bookId || !workspaceUser?.id || publishing) return;
    if (!window.confirm("Unpublish this Yearbuk? Its public link will stop displaying the yearbook until you publish it again.")) return;
    setPublishing(true);
    setBuilderError("");
    try {
      const response = await fetch(`/api/schools/${encodeURIComponent(schoolId)}/books/${encodeURIComponent(bookId)}/publish`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${workspaceUser.id}`,
          ...(workspaceUser.authVersion !== undefined ? { "X-Auth-Version": String(workspaceUser.authVersion) } : {}),
        },
        body: JSON.stringify({ published: false }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Could not unpublish this Yearbuk.");
      setPublished(false);
      setHasUnpublishedChanges(false);
    } catch (error) {
      setBuilderError(error instanceof Error ? error.message : "Could not unpublish this Yearbuk.");
    } finally {
      setPublishing(false);
    }
  };

  const uploadBuilderImage = async (file: File) => {
    if (!schoolId || !bookId || !workspaceUser?.id) throw new Error("Open this Yearbuk from your organization Books page first.");
    if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
    if (file.size > 10 * 1024 * 1024) throw new Error("Choose an image smaller than 10MB.");
    const form = new FormData();
    form.append("file", file);
    const response = await fetch(`/api/schools/${encodeURIComponent(schoolId)}/books/${encodeURIComponent(bookId)}/assets`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${workspaceUser.id}`,
        ...(workspaceUser.authVersion !== undefined ? { "X-Auth-Version": String(workspaceUser.authVersion) } : {}),
      },
      body: form,
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.message || "Image upload failed.");
    return payload.imageUrl as string;
  };

  const currentBuilderSnapshot = JSON.stringify({ content, featuredSlides, featuredTitle, featuredTitleFont, featuredTitleColor, featuredDescription, introEyebrow, introHeading });
  useEffect(() => {
    setHasUnpublishedChanges(Boolean(published && publishedSnapshotRef.current !== currentBuilderSnapshot));
  }, [published, currentBuilderSnapshot]);
  useEffect(() => {
    if (builderLoaded && savedSnapshotRef.current && currentBuilderSnapshot !== savedSnapshotRef.current) {
      setBuilderSaveState((state) => state === "saving" ? state : "ready");
    }
  }, [builderLoaded, currentBuilderSnapshot, builderSaveState]);

  // Save a short time after the latest edit. If an earlier save is still in
  // flight, the save-state change below schedules another pass for newer edits.
  useEffect(() => {
    if (!builderLoaded || !savedSnapshotRef.current || currentBuilderSnapshot === savedSnapshotRef.current || builderSaveState !== "ready") return;
    const timer = window.setTimeout(() => {
      void saveBuilder();
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [builderLoaded, currentBuilderSnapshot, builderSaveState, saveBuilder]);

  useEffect(() => {
    if (featuredSlides.length < 2) { setFeaturedSlideIndex(0); return; }
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setFeaturedSlideIndex((current) => (current + 1) % featuredSlides.length);
      }
    }, 6000);
    return () => window.clearInterval(timer);
  }, [featuredSlides.length]);

  useEffect(() => {
    if (featuredSlides.length < 2) return;
    const nextSlide = featuredSlides[(featuredSlideIndex + 1) % featuredSlides.length];
    if (!nextSlide?.imageUrl) return;
    const image = new window.Image();
    image.decoding = "async";
    image.src = nextSlide.imageUrl;
  }, [featuredSlides, featuredSlideIndex]);
  useEffect(() => {
    if (!builderLoaded || isPublicRoute) return;
    const selectedNodeExists = Boolean(selectedNodeId && findNode(content, selectedNodeId));
    try {
      localStorage.setItem(builderViewStateKey, JSON.stringify({
        selectedNodeId: selectedNodeExists ? selectedNodeId : null,
        selected: selectedNodeExists ? selected : "cover",
        expandedIds,
      }));
    } catch {}
    if (selectedNodeId && !selectedNodeExists) {
      setSelectedNodeId(null);
      setSelected("cover");
    }
  }, [builderLoaded, isPublicRoute, builderViewStateKey, selectedNodeId, selected, expandedIds, content]);

  const contentIndex = useMemo(() => {
    const byId = new Map<string, ContentNode>();
    const parentFolderById = new Map<string, string | null>();
    const graduatingSetById = new Map<string, ContentNode | undefined>();
    const visit = (nodes: ContentNode[], parentFolderId: string | null, inheritedSet: ContentNode | null) => {
      for (const node of nodes) {
        byId.set(node.id, node);
        parentFolderById.set(node.id, parentFolderId);
        const activeSet = node.kind === "folder" && node.folderType === "graduating-set" ? node : inheritedSet;
        graduatingSetById.set(node.id, activeSet || undefined);
        visit(node.children, node.kind === "folder" ? node.id : parentFolderId, activeSet);
      }
    };
    visit(content, null, null);
    return { byId, parentFolderById, graduatingSetById };
  }, [content]);
  const selectedNode = selectedNodeId ? contentIndex.byId.get(selectedNodeId) : undefined;
  const selectedNodeInGraduatingSet = selectedNode ? Boolean(contentIndex.graduatingSetById.get(selectedNode.id)) : false;
  const selectedGraduatingSet = selectedNode ? contentIndex.graduatingSetById.get(selectedNode.id) : undefined;
  const activeMemberFields = selectedNode?.kind === "user" ? (selectedNode.profileFields || selectedGraduatingSet?.profileFields || []) : [];
  const selectedParentFolderId = selectedNode ? contentIndex.parentFolderById.get(selectedNode.id) ?? null : null;
  useEffect(() => {
    if (!selectedNode) return;
    const imageUrls = [selectedNode.imageUrl, selectedNode.graduationImageUrl, ...selectedNode.children.map((child) => child.imageUrl), ...selectedNode.children.map((child) => child.graduationImageUrl)].filter((url): url is string => Boolean(url));
    for (const url of imageUrls) {
      const image = new window.Image();
      image.decoding = "async";
      image.src = url;
    }
  }, [selectedNode]);
  const canEditProfileAnswers = Boolean(!isPublicRoute && selectedNode?.kind === "user" && activeMemberFields.length);
  const handleProfileAnswersChanged = useCallback((answers: Record<string, string>) => {
    if (!selectedNode) return;
    profileResponsesRef.current = { ...profileResponsesRef.current, [selectedNode.id]: answers };
  }, [selectedNode?.id]);
  const handleProfileAnswersSaved = useCallback((answers: Record<string, string>) => {
    if (!selectedNode) return;
    profileResponsesRef.current = { ...profileResponsesRef.current, [selectedNode.id]: answers };
    setProfileResponses((current) => ({ ...current, [selectedNode.id]: answers }));
  }, [selectedNode?.id]);
  const persistProfileTemplates = async (nextTemplates: ProfileTemplate[]) => {
    if (!workspaceUser?.id) throw new Error("Sign in with your organization account to manage templates.");
    const response = await fetch("/api/schools/" + encodeURIComponent(schoolId) + "/profile-field-templates", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + workspaceUser.id, ...(workspaceUser.authVersion !== undefined ? { "X-Auth-Version": String(workspaceUser.authVersion) } : {}) },
      body: JSON.stringify({ templates: nextTemplates }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.message || "Could not save profile templates.");
    setProfileTemplates(Array.isArray(payload.templates) ? payload.templates : nextTemplates);
  };
  const beginTemplate = (template?: ProfileTemplate) => {
    setTemplateError("");
    setEditingTemplateId(template?.id || null);
    setTemplateName(template?.name || "");
    setTemplateFields(template ? template.fields.map((field) => ({ ...field })) : []);
    setTemplateFieldLabel("");
    setTemplateFieldType("short-text");
    setTemplateEditing(true);
  };
  const addTemplateField = () => {
    const label = templateFieldLabel.trim();
    if (!label || templateFields.length >= 30 || templateFields.some((field) => field.label.trim().toLowerCase() === label.toLowerCase())) return;
    setTemplateFields((fields) => [...fields, { id: "field-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7), label, type: templateFieldType }]);
    setTemplateFieldLabel("");
    setTemplateFieldRequired(false);
  };
  const saveTemplate = async () => {
    if (!templateName.trim() || !templateFields.length || templateSaving) return;
    const template: ProfileTemplate = { id: editingTemplateId || "template-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7), name: templateName.trim(), fields: templateFields };
    const next = editingTemplateId ? profileTemplates.map((item) => item.id === editingTemplateId ? template : item) : [...profileTemplates, template];
    setTemplateSaving(true);
    setTemplateError("");
    try { await persistProfileTemplates(next); setTemplateEditing(false); }
    catch (error) { setTemplateError(error instanceof Error ? error.message : "Could not save profile template."); }
    finally { setTemplateSaving(false); }
  };
  const deleteTemplate = async (templateId: string) => {
    setTemplateSaving(true);
    setTemplateError("");
    try { await persistProfileTemplates(profileTemplates.filter((template) => template.id !== templateId)); }
    catch (error) { setTemplateError(error instanceof Error ? error.message : "Could not delete profile template."); }
    finally { setTemplateSaving(false); }
  };
  const applyTemplateToSet = (template: ProfileTemplate) => {
    if (!selectedGraduatingSet) return;
    setContent((current) => updateTree(current, selectedGraduatingSet.id, (node) => ({
      ...node,
      profileFields: template.fields.map((field) => {
        const existing = (node.profileFields || []).find((item) => item.templateFieldId === field.id || item.label.trim().toLowerCase() === field.label.trim().toLowerCase());
        return { id: existing?.id || node.id + "-field-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7), label: field.label, type: field.type, templateFieldId: field.id };
      }),
    })));
  };
  const addGraduatingSetField = () => {
    const label = setFieldLabel.trim();
    if (!selectedGraduatingSet || !label || (selectedGraduatingSet.profileFields || []).length >= 30 || (selectedGraduatingSet.profileFields || []).some((field) => field.label.trim().toLowerCase() === label.toLowerCase())) return;
    setContent((current) => updateTree(current, selectedGraduatingSet.id, (node) => ({ ...node, profileFields: [...(node.profileFields || []), { id: node.id + "-field-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7), label, type: setFieldType }] })));
    setSetFieldLabel("");
  };
  const applyTemplateToMember = (template: ProfileTemplate) => {
    if (!selectedNode || selectedNode.kind !== "user") return;
    setContent((current) => updateTree(current, selectedNode.id, (node) => ({
      ...node,
      profileFields: template.fields.map((field) => {
        const existing = (node.profileFields || []).find((item) => item.templateFieldId === field.id || item.label.trim().toLowerCase() === field.label.trim().toLowerCase());
        return { id: existing?.id || node.id + "-field-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7), label: field.label, type: field.type, templateFieldId: field.id };
      }),
    })));
  };
  const addMemberProfileField = () => {
    const label = setFieldLabel.trim();
    if (!selectedNode || selectedNode.kind !== "user" || !label || (selectedNode.profileFields || []).length >= 30 || (selectedNode.profileFields || []).some((field) => field.label.trim().toLowerCase() === label.toLowerCase())) return;
    setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, profileFields: [...(node.profileFields || []), { id: node.id + "-field-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7), label, type: setFieldType }] })));
    setSetFieldLabel("");
  };
  useEffect(() => { setProfileTab("contact"); setProfileMenuOpen(false); }, [selectedNodeId]);
  useEffect(() => {
    const container = graduatingTitleContainerRef.current;
    if (!container || selectedNode?.kind !== "folder" || !["graduating-set", "class"].includes(selectedNode.folderType ?? "class")) return;

    const heading = container.querySelector("h2");
    if (!heading) return;

    const fitTitle = () => {
      const availableWidth = container.clientWidth;
      if (!availableWidth) return;
      const styles = window.getComputedStyle(heading);
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      if (!context) return;

      const weight = styles.fontWeight || "700";
      const family = styles.fontFamily || "sans-serif";
      const letterSpacing = Number.parseFloat(styles.letterSpacing) || 0;
      const title = selectedNode.name || "";
      const fits = (size: number) => {
        context.font = `${weight} ${size}px ${family}`;
        return context.measureText(title).width + Math.max(0, title.length - 1) * letterSpacing <= availableWidth;
      };

      let low = 8;
      let high = 40;
      if (!fits(low)) {
        setGraduatingTitleFontSize(low);
        return;
      }
      for (let step = 0; step < 12; step += 1) {
        const middle = (low + high) / 2;
        if (fits(middle)) low = middle;
        else high = middle;
      }
      setGraduatingTitleFontSize(Math.floor(low * 10) / 10);
    };

    fitTitle();
    const observer = new ResizeObserver(fitTitle);
    observer.observe(container);
    return () => observer.disconnect();
  }, [selectedNode?.id, selectedNode?.name, selectedNode?.folderType, previewMode]);
  const targetFolderId = selectedNode?.kind === "folder" ? selectedNode.id : null;
  const selectedSection = starterSections.find((section) => section.id === selected) || starterSections[0];

  const openFeaturedMemoryDialog = async () => {
    setFeaturedMemoryDialogOpen(true);
    setFeaturedMemorySearch("");
    setFeaturedMemoryError("");
    if (featuredMemoryResults.length) return;
    setFeaturedMemoryLoading(true);
    try {
      const response = await fetch(`/api/schools/${encodeURIComponent(schoolId)}/memories-all`, {
        headers: {
          Authorization: `Bearer ${workspaceUser?.id}`,
          ...(workspaceUser?.authVersion !== undefined ? { "X-Auth-Version": String(workspaceUser.authVersion) } : {}),
        },
        cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Could not load organization memories.");
      setFeaturedMemoryResults(Array.isArray(payload) ? payload : []);
    } catch (error) {
      setFeaturedMemoryError(error instanceof Error ? error.message : "Could not load organization memories.");
    } finally {
      setFeaturedMemoryLoading(false);
    }
  };

  const openContentDialog = async (kind: "user" | "memory" | "image", parentId: string | null) => {
    setContentDialogKind(kind);
    setContentDialogMode("upload");
    setAddParentId(parentId);
    setDialogError("");
    setChosenUser(null);
    setChosenMemory(null);
    setUserSearch("");
    setUserResults([]);
    setPersonName("");
    setPersonRole("");
    setPersonDescription("");
    setPersonImagePreview("");
    setPersonCropSource("");
    setPersonCrop({ x: 0, y: 0 });
    setPersonCropZoom(1);
    setPersonCroppedArea(null);
    setMemoryTitle("");
    setMemoryDescription("");
    setMemoryImageFile(null);
    setMemoryImagePreview("");
    if (kind === "memory" || kind === "image") {
      const schoolId = workspaceUser?.schoolId || workspaceUser?.id;
      if (!schoolId) {
        setDialogError("Your organization workspace could not be identified. Please sign in again.");
        return;
      }
      setDialogBusy(true);
      try {
        const response = await fetch(`/api/schools/${encodeURIComponent(schoolId)}/memories-all`, { cache: "no-store" });
        if (!response.ok) throw new Error("Could not load the organization's approved memories.");
        setMemoryResults(await response.json());
      } catch (error) {
        setDialogError(error instanceof Error ? error.message : "Could not load memories.");
      } finally {
        setDialogBusy(false);
      }
    }
  };

  const addContentNode = (node: ContentNode) => {
    if (node.kind === "user" && addParentId) {
      const parent = findNode(content, addParentId);
      const graduatingSet = findGraduatingSetForNode(content, addParentId) || (parent?.kind === "folder" && parent.folderType === "graduating-set" ? parent : undefined);
      if (graduatingSet) node.profileFields = (graduatingSet.profileFields || []).map((field) => ({ ...field }));
    }
    setContent((current) => addToFolder(current, addParentId, node));
    if (addParentId) setExpandedIds((current) => current.includes(addParentId) ? current : [...current, addParentId]);
    setSelectedNodeId(node.id);
    setSelected("groups");
    setContentDialogKind(null);
    setAdding(false);
  };

  const handlePersonImage = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setDialogError("Choose an image file."); return; }
    if (file.size > 10 * 1024 * 1024) { setDialogError("Choose an image smaller than 10MB."); return; }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPersonCropSource(reader.result);
        setPersonCrop({ x: 0, y: 0 });
        setPersonCropZoom(1);
        setPersonCroppedArea(null);
      }
    };
    reader.readAsDataURL(file);
    setDialogError("");
  };

  const confirmPersonCrop = async () => {
    if (!personCropSource || !personCroppedArea) { setDialogError("Adjust the crop area before continuing."); return; }
    setDialogBusy(true);
    setDialogError("");
    try {
      const image = new window.Image();
      image.src = personCropSource;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("Could not read the selected image."));
      });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(personCroppedArea.width);
      canvas.height = Math.round(personCroppedArea.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Image cropping is not supported in this browser.");
      context.drawImage(image, personCroppedArea.x, personCroppedArea.y, personCroppedArea.width, personCroppedArea.height, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Could not create the cropped image.")), "image/jpeg", 0.92));
      const croppedFile = new File([blob], "student-photo.jpg", { type: "image/jpeg" });
      setPersonImagePreview(await uploadBuilderImage(croppedFile));
      setPersonCropSource("");
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : "Could not crop or upload the image.");
    } finally {
      setDialogBusy(false);
    }
  };

  const handleFeaturedImage = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setBuilderError("Choose an image file."); return; }
    if (file.size > 10 * 1024 * 1024) { setBuilderError("Choose an image smaller than 10MB."); return; }
    setFeaturedCropFile(file);
    setFeaturedAddDialogOpen(false);
  };
  const saveGraduatingSetCrop = async (blob: Blob) => {
    if (!selectedNodeId) return;
    try {
      const file = new File([blob], `graduating-set-${Date.now()}.jpg`, { type: "image/jpeg" });
      const imageUrl = await uploadBuilderImage(file);
      setContent((current) => updateTree(current, selectedNodeId, (node) => ({ ...node, imageUrl })));
      setGraduatingSetCropFile(null);
    } catch (error) {
      setBuilderError(error instanceof Error ? error.message : "Could not upload the graduating-set photo.");
    }
  };

  const handleGraduatingSetImage = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setBuilderError("Choose an image file."); return; }
    if (file.size > 10 * 1024 * 1024) { setBuilderError("Choose an image smaller than 10MB."); return; }
    setGraduatingSetCropFile(file);
  };

  const saveStudentGraduationCrop = async (blob: Blob) => {
    if (!selectedNodeId) return;
    try {
      const file = new File([blob], `student-graduation-${Date.now()}.jpg`, { type: "image/jpeg" });
      const imageUrl = await uploadBuilderImage(file);
      setContent((current) => updateTree(current, selectedNodeId, (node) => ({ ...node, graduationImageUrl: imageUrl })));
      setStudentGraduationCropFile(null);
    } catch (error) {
      setBuilderError(error instanceof Error ? error.message : "Could not upload the graduation photograph.");
    }
  };

  const handleStudentGraduationImage = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setBuilderError("Choose an image file."); return; }
    if (file.size > 10 * 1024 * 1024) { setBuilderError("Choose an image smaller than 10MB."); return; }
    setStudentGraduationCropFile(file);
  };

  const saveFeaturedCrop = async (blob: Blob) => {
    try {
      setBuilderSaveState("ready");
      const file = new File([blob], `featured-image-${Date.now()}.png`, { type: "image/png" });
      const imageUrl = await uploadBuilderImage(file);
      setFeaturedSlides(current => current.length >= 10 ? current : [...current, { id: `featured-${Date.now()}`, imageUrl, title: "Featured image" }]);
      setFeaturedCropFile(null);
    } catch (error) { setBuilderError(error instanceof Error ? error.message : "Image upload failed."); }
  };
  const addFeaturedMemory = (memory: FeaturedMemory) => {
    if (featuredSlides.length >= 10 || !memory.imageUrl) return;
    setFeaturedSlides(current => current.length >= 10 ? current : [...current, { id: `featured-memory-${memory.id}-${Date.now()}`, imageUrl: memory.imageUrl!, title: memory.title, memory }]);
    setFeaturedMemoryDialogOpen(false);
  };
  const removeFeaturedSlide = (id: string) => {
    setFeaturedSlides(current => current.filter(slide => slide.id !== id));
    setFeaturedSlideIndex(0);
  };

  const handleMemoryImage = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setDialogError("Choose an image file."); return; }
    if (file.size > 10 * 1024 * 1024) { setDialogError("Choose an image smaller than 10MB."); return; }
    setMemoryImageFile(file);
    const reader = new FileReader();
    reader.onload = () => { if (typeof reader.result === "string") setMemoryImagePreview(reader.result); };
    reader.readAsDataURL(file);
    setDialogError("");
  };

  const searchExistingUsers = async (query: string) => {
    setUserSearch(query);
    setChosenUser(null);
    if (query.trim().length < 2) { setUserResults([]); return; }
    try {
      const response = await fetch(`/api/schools/${encodeURIComponent(schoolId)}/member-users/search?q=${encodeURIComponent(query.trim())}`, {
        headers: {
          ...(workspaceUser?.id ? { Authorization: `Bearer ${workspaceUser.id}` } : {}),
          ...(workspaceUser?.authVersion !== undefined ? { "X-Auth-Version": String(workspaceUser.authVersion) } : {}),
        },
      });
      if (!response.ok) throw new Error("Could not search this organization's members.");
      const results = await response.json();
      setUserResults(Array.isArray(results) ? results : []);
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : "Could not search users.");
    }
  };

  const saveUploadedPerson = () => {
    if (!personName.trim() || !personImagePreview) {
      setDialogError("Add the person's name and photograph.");
      return;
    }
    addContentNode({
      id: `user-${Date.now()}`, name: personName.trim(), kind: "user", children: [],
      imageUrl: personImagePreview, subtitle: personRole.trim() || undefined,
      description: personDescription.trim(), source: "uploaded",
    });
  };

  const connectExistingUser = () => {
    if (!chosenUser) return;
    addContentNode({
      id: `user-${chosenUser.id}-${Date.now()}`, name: chosenUser.fullName, kind: "user", children: [],
      imageUrl: chosenUser.profileImage || null, subtitle: personRole.trim() || undefined,
      description: personDescription.trim(),
      sourceId: chosenUser.id, source: "connected",
    });
  };

  const uploadMemory = async () => {
    const schoolId = workspaceUser?.schoolId || workspaceUser?.id;
    if (!schoolId || !workspaceUser?.id) { setDialogError("Your organization account could not be identified. Please sign in again."); return; }
    if (!memoryTitle.trim() || !memoryImageFile || !memoryDate) {
      setDialogError("Add a title, image, and event date.");
      return;
    }
    setDialogBusy(true);
    setDialogError("");
    try {
      const form = new FormData();
      form.append("memoryFile", memoryImageFile);
      form.append("title", memoryTitle.trim());
      form.append("description", memoryDescription.trim());
      form.append("eventDate", memoryDate);
      form.append("year", memoryDate.slice(0, 4));
      form.append("category", memoryCategory);
      form.append("schoolId", schoolId);
      const response = await fetch("/api/memories", { method: "POST", headers: { Authorization: `Bearer ${workspaceUser.id}` }, body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Memory upload failed.");
      if (contentDialogKind === "image") {
        if (!result.imageUrl) throw new Error("The uploaded memory has no image to use.");
        setImageItemPreview(result.imageUrl);
        setImageItemName(result.title || memoryTitle.trim() || "Image");
        setContentDialogKind(null);
        return;
      }
      addContentNode({
        id: `memory-${result.id}`, name: result.title || memoryTitle.trim(), kind: "memory", children: [],
        imageUrl: result.imageUrl,
        description: result.description || memoryDescription.trim(), sourceId: result.id, source: "uploaded",
        subtitle: result.year ? String(result.year) : memoryDate.slice(0, 4),
      });
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : "Memory upload failed.");
    } finally {
      setDialogBusy(false);
    }
  };

  const connectExistingMemory = () => {
    if (!chosenMemory) return;
    if (contentDialogKind === "image") {
      if (!chosenMemory.imageUrl) { setDialogError("This memory does not have an image."); return; }
      setImageItemPreview(chosenMemory.imageUrl);
      setImageItemName(chosenMemory.title || "Image");
      setContentDialogKind(null);
      return;
    }
    addContentNode({
      id: `memory-${chosenMemory.id}-${Date.now()}`, name: chosenMemory.title, kind: "memory", children: [],
      imageUrl: chosenMemory.imageUrl || null, description: chosenMemory.description || "",
      sourceId: chosenMemory.id, source: "connected", subtitle: String(chosenMemory.year || ""),
    });
  };

  const addItem = () => {
    if (newKind === "image") {
      if (!imageItemPreview) return;
      const parentId = targetFolderId;
      const node: ContentNode = { id: `image-${Date.now()}`, name: imageItemName.trim() || "Image", kind: "image", imageUrl: imageItemPreview, children: [] };
      setContent((current) => addToFolder(current, parentId, node));
      if (parentId) setExpandedIds((current) => current.includes(parentId) ? current : [...current, parentId]);
      setSelectedNodeId(node.id);
      setSelected("groups");
      setImageItemPreview("");
      setImageItemName("Image");
      setAdding(false);
      return;
    }
    if (newKind === "user" || newKind === "memory") {
      void openContentDialog(newKind, targetFolderId);
      return;
    }
    const name = newName.trim();
    if (!name) return;
    const parentId = targetFolderId;
    const node: ContentNode = { id: `${newKind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name, kind: newKind, ...(newKind === "folder" ? { folderType: newFolderType } : {}), children: [] };
    setContent((current) => addToFolder(current, parentId, node));
    if (parentId) setExpandedIds((current) => current.includes(parentId) ? current : [...current, parentId]);
    setSelectedNodeId(node.id);
    setSelected("groups");
    setNewName("");
    setAdding(false);
  };

  const saveRename = () => {
    if (!selectedNodeId || !renameValue.trim()) return;
    setContent((current) => updateTree(current, selectedNodeId, (node) => ({ ...node, name: renameValue.trim() })));
    setRenaming(false);
  };

  const reorderTopLevelFolders = (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    setContent((current) => {
      const sourceIndex = current.findIndex((node) => node.id === sourceId && node.kind === "folder");
      const targetIndex = current.findIndex((node) => node.id === targetId && node.kind === "folder");
      if (sourceIndex < 0 || targetIndex < 0) return current;
      const reordered = [...current];
      const [moved] = reordered.splice(sourceIndex, 1);
      reordered.splice(targetIndex, 0, moved);
      return reordered;
    });
  };

  const renderTree = (nodes: ContentNode[], depth = 0): React.ReactNode => nodes.map((node) => {
    const Icon = kindIcon(node.kind);
    const expanded = expandedIds.includes(node.id);
    const active = selectedNodeId === node.id;
    const canReorder = depth === 0 && node.kind === "folder";
    const isDragged = draggedTopLevelFolderId === node.id;
    return (
      <div key={node.id}>
        <div
          className={`group flex items-center gap-1 rounded-lg pr-1 transition ${active ? "bg-blue-500/15 ring-1 ring-blue-300/20" : "hover:bg-white/5"} ${isDragged ? "opacity-40" : ""} ${canReorder ? "cursor-grab active:cursor-grabbing" : ""}`}
          style={{ paddingLeft: 8 + depth * 14 }}
          draggable={canReorder}
          onDragStart={canReorder ? (event) => { setDraggedTopLevelFolderId(node.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", node.id); } : undefined}
          onDragOver={canReorder ? (event) => { if (draggedTopLevelFolderId && draggedTopLevelFolderId !== node.id) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } } : undefined}
          onDrop={canReorder ? (event) => { event.preventDefault(); const sourceId = draggedTopLevelFolderId || event.dataTransfer.getData("text/plain"); reorderTopLevelFolders(sourceId, node.id); setDraggedTopLevelFolderId(null); } : undefined}
          onDragEnd={canReorder ? () => setDraggedTopLevelFolderId(null) : undefined}
        >
          {node.kind === "folder" ? (
            <button type="button" aria-label={expanded ? "Collapse folder" : "Expand folder"} onClick={() => setExpandedIds((ids) => expanded ? ids.filter((id) => id !== node.id) : [...ids, node.id])} className="p-1 text-white/45">{expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}</button>
          ) : <span className="w-5" />}
          <button type="button" onClick={() => { if (node.kind === "image" && node.imageUrl) { openImageLightbox(node.imageUrl); return; } setSelectedNodeId(node.id); setSelected("groups"); setRenaming(false); }} className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-xs">{canReorder && <GripVertical className="h-3.5 w-3.5 shrink-0 text-white/25 transition group-hover:text-white/60" />}
            <Icon className={`h-4 w-4 shrink-0 ${node.kind === "folder" ? "text-blue-200" : "text-blue-200/80"}`} />
            <span className={`truncate ${active ? "text-white" : "text-white/70"}`}>{node.name}</span>
          </button>
          {(node.kind === "image" || node.kind === "memory" || node.kind === "user") && <button type="button" title={"Delete " + (node.kind === "memory" ? "memory" : node.kind === "user" ? "person" : "image")} aria-label={"Delete " + node.name} onClick={(event) => { event.stopPropagation(); setContent((current) => removeFromTree(current, node.id)); if (selectedNodeId === node.id) setSelectedNodeId(null); }} className="rounded p-1 text-white/35 hover:bg-red-500/15 hover:text-red-300"><Trash2 className="h-3.5 w-3.5" /></button>}
          {node.kind === "folder" && <button type="button" title="Add inside this folder" onClick={() => { setSelectedNodeId(node.id); setSelected("groups"); setAdding(true); setNewKind("folder"); setAddParentId(node.id); }} className="rounded p-1 text-white/25 opacity-0 hover:bg-white/10 hover:text-white group-hover:opacity-100"><Plus className="h-3.5 w-3.5" /></button>}
        </div>
        {node.kind === "folder" && expanded && node.children.length > 0 && <div>{renderTree(node.children, depth + 1)}</div>}
      </div>
    );
  });

  return (
    <ViewerDashboardLayout
      enabled={isPublicRoute}
      user={workspaceUser}
      onBack={() => {
        if (window.history.length > 1) window.history.back();
        else setLocation("/");
      }}
    >
    <div className={isPublicRoute ? "min-h-[calc(100dvh-5rem)] bg-[#f7f8fb] text-slate-900" : "min-h-screen bg-[#07152f] text-white"}>
      {!isPublicRoute && <div className="sticky top-0 z-20 border-b border-white/10 bg-[#07152f]/95 py-3 backdrop-blur-xl">
        <div className="flex w-full flex-wrap items-center justify-between gap-3 px-3 sm:px-5">
          <div className="min-w-0"><div className="flex items-center gap-2 text-xs text-blue-200/70"><button type="button" onClick={() => setLocation("/yearbooks")} className="hover:text-white">Books</button><ChevronRight className="h-3 w-3" /><span>Yearbuk builder</span></div><h1 className="mt-1 truncate text-lg font-semibold sm:text-xl">{bookTitle}</h1><p className="text-xs text-white/50">{builderSaveState === "saving" ? "Saving draft changes…" : builderSaveState === "error" ? "Save failed" : published ? hasUnpublishedChanges ? "Published version unchanged · draft has unpublished changes" : "Published · public version is up to date" : builderSaveState === "saved" ? "All changes saved · Draft" : "Draft · changes save automatically"}</p></div>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center"><button type="button" onClick={() => void saveBuilder()} disabled={!builderLoaded || builderLoading || builderSaveState === "saving" || publishing} className="inline-flex h-9 min-w-[8.5rem] items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-medium text-white hover:bg-white/10 disabled:opacity-40"><Save className="h-4 w-4" /> {builderSaveState === "saving" ? "Saving…" : "Save"}</button><button type="button" onClick={() => void handlePublish()} disabled={!builderLoaded || builderLoading || publishing || builderSaveState === "saving"} className="inline-flex h-9 min-w-[8.5rem] items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40"><Globe2 className="h-4 w-4" /> {publishing ? "Please wait…" : published ? "Publish updates" : "Publish"}</button>{published && <><button type="button" onClick={() => void handleUnpublish()} disabled={publishing} className="inline-flex h-9 min-w-[8.5rem] items-center justify-center gap-2 rounded-lg border border-amber-300/30 px-3 text-xs font-medium text-amber-100 hover:bg-amber-500/10 disabled:opacity-40">Unpublish</button><button type="button" onClick={() => setLocation(`/yearbuk/${encodeURIComponent(schoolId)}/${encodeURIComponent(bookId)}`)} className="inline-flex h-9 min-w-[8.5rem] items-center justify-center gap-2 rounded-lg border border-white/15 px-3 text-xs font-medium text-white hover:bg-white/10">View live</button></>}</div>
        </div>
      </div>}

      {builderLoading ? (isPublicRoute ? <LoadingSplash /> : <div className="mx-auto flex min-h-[50vh] max-w-xl items-center justify-center px-4 text-sm text-white/60">Loading Yearbuk…</div>) : builderError && !builderLoaded ? <div className={isPublicRoute ? "flex min-h-screen items-center justify-center p-6 text-center text-sm text-slate-600" : "mx-auto max-w-xl p-6"}><div className={isPublicRoute ? "max-w-md" : "rounded-xl border border-red-300/20 bg-red-500/10 p-4 text-sm text-red-100"}>{builderError}</div>{!isPublicRoute && <button type="button" onClick={() => setLocation("/yearbooks")} className="mt-4 rounded-lg border border-white/15 px-4 py-2 text-sm text-white/75 hover:bg-white/5">Back to Books</button>}</div> : <>
      <div className={isPublicRoute ? "grid w-full grid-cols-1 gap-0 p-0" : "grid w-full grid-cols-1 gap-3 p-0 xl:grid-cols-[270px_minmax(0,1fr)_270px]"}>
        {!isPublicRoute && <aside className="overflow-hidden rounded-none border-y border-white/10 bg-white/[0.045]">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3"><div><p className="text-sm font-semibold">Structure</p><p className="text-[11px] text-white/45">Build your own hierarchy</p></div></div>
          <div className="space-y-1 p-2">
            <button type="button" onClick={() => { setSelected("cover"); setSelectedNodeId(null); }} className={`flex w-full items-center gap-2 rounded-xl px-3 py-3 text-left text-sm transition ${selected === "cover" ? "border border-blue-300/25 bg-blue-500/15 text-white" : "text-white/75 hover:bg-white/5"}`}><LayoutTemplate className="h-4 w-4 shrink-0 text-blue-200" /><span className="min-w-0 flex-1">Home page</span></button>
            <button type="button" onClick={() => { setTemplatesOpen(true); setTemplateEditing(false); }} className="flex w-full items-center gap-2 rounded-xl px-3 py-3 text-left text-sm text-white/75 transition hover:bg-white/5"><FileText className="h-4 w-4 shrink-0 text-blue-200" /><span className="min-w-0 flex-1">Profile field templates</span><ChevronRight className="h-3.5 w-3.5 text-white/35" /></button>
            <div className="mt-2 border-t border-white/10 pt-2"><div className="flex items-center justify-between px-2 py-2"><span className="text-[10px] font-semibold uppercase tracking-wider text-white/40">Your content</span><button type="button" onClick={() => { setSelectedNodeId(null); setAdding(true); setNewKind("folder"); setSelected("groups"); setAddParentId(null); }} className="text-[10px] text-blue-200 hover:text-white">+ Add item</button></div>{content.length ? renderTree(content) : <p className="px-3 py-4 text-[11px] leading-relaxed text-white/35">No folders or students have been added yet.</p>}</div>
            {adding && (
              <div className="mt-3 space-y-2 rounded-xl border border-blue-300/20 bg-blue-500/10 p-3">
                <div className="flex items-center justify-between"><p className="text-xs font-semibold text-white">{targetFolderId ? `Add inside ${selectedNode?.name}` : "Add to experience"}</p><button type="button" onClick={() => setAdding(false)} className="text-white/45 hover:text-white"><X className="h-3.5 w-3.5" /></button></div>
                <select value={newKind === "user" ? "user" : newKind === "image" ? "image" : newFolderType === "graduating-set" ? "graduating-set" : "folder"} onChange={(event) => { if (event.target.value === "user" || event.target.value === "image") { setNewKind(event.target.value as ContentKind); setImageItemPreview(""); setImageItemName("Image"); } else { setNewKind("folder"); setNewFolderType(event.target.value === "graduating-set" ? "graduating-set" : "class"); } }} className="w-full rounded-lg border border-white/10 bg-[#10264a] px-2.5 py-2 text-xs text-white"><option value="folder">Group</option><option value="graduating-set">Graduating Set</option><option value="user">Member</option><option value="image">Image</option></select>
                {newKind === "image" ? (
                  imageItemPreview ? <div className="relative aspect-video overflow-hidden"><img src={imageItemPreview} alt="Selected image" className="h-full w-full object-cover" /><button type="button" onClick={() => { setImageItemPreview(""); setImageItemName("Image"); }} className="absolute right-2 top-2 rounded-md bg-black/70 px-2 py-1 text-[10px] text-white hover:bg-red-600">Remove image</button></div> : <button type="button" onClick={() => void openContentDialog("memory", targetFolderId)} aria-label="Add image" title="Add image" className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-white/80 transition hover:bg-white/10"><Plus className="h-4 w-4" /></button>
                ) : newKind !== "user" && newKind !== "memory" && <input autoFocus value={newName} onChange={(event) => setNewName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") addItem(); }} className="w-full rounded-lg border border-white/10 bg-black/20 px-2.5 py-2 text-xs text-white outline-none placeholder:text-white/30 focus:border-blue-300/50" />}
                <div className="flex gap-2"><button type="button" onClick={addItem} disabled={newKind === "image" ? !imageItemPreview : newKind !== "user" && newKind !== "memory" && !newName.trim()} className="flex-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">{newKind === "image" ? "Add item" : newKind === "user" || newKind === "memory" ? "Continue" : "Add item"}</button><button type="button" onClick={() => { setAdding(false); setImageItemPreview(""); setImageItemName("Image"); }} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60">Cancel</button></div>
              </div>
            )}
          </div>
          
        </aside>}

        <main className={isPublicRoute ? "min-w-0 overflow-hidden bg-[#f7f8fb]" : "min-w-0 overflow-hidden rounded-none border-y border-white/10 bg-[#0b1d3c]"}>
          {!isPublicRoute && <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3"><div><p className="text-sm font-semibold">Workspace preview</p></div><div className="hidden items-center gap-1 rounded-lg border border-white/10 bg-black/15 p-1 lg:flex">{([{ id: "desktop", icon: Monitor, label: "Desktop" }, { id: "mobile", icon: Smartphone, label: "Phone" }] as const).map((mode) => { const Icon = mode.icon; return <button key={mode.id} type="button" onClick={() => setPreviewMode(mode.id)} aria-label={mode.label + " preview"} className={`rounded-md p-2 transition ${previewMode === mode.id ? "bg-white/15 text-white" : "text-white/40 hover:text-white"}`}><Icon className="h-4 w-4" /></button>; })}</div></div>}
          <div className={isPublicRoute ? (previewDarkMode ? "min-h-screen overflow-x-hidden bg-[#0b1220] p-0" : "min-h-screen overflow-x-hidden bg-[#f7f8fb] p-0") : previewMode === "mobile" ? "overflow-x-auto bg-[#08162e] p-0" : "overflow-x-auto bg-[#08162e] p-3 sm:p-5"}><div className={`yearbook-preview-shell mx-auto flex ${isPublicRoute ? "min-h-screen" : previewMode === "desktop" ? "min-h-[100dvh]" : "min-h-[680px]"} flex-col overflow-hidden text-slate-900 transition-all duration-300 ${previewDarkMode ? "yearbook-preview-dark bg-[#0b1220]" : "bg-[#f7f8fb]"} ${isPublicRoute ? "w-full max-w-none rounded-none border-0 shadow-none" : previewMode === "desktop" ? "w-full max-w-none rounded-xl border border-white/10 shadow-2xl" : "w-full max-w-[390px] rounded-none border-0 shadow-none"}`}>
            <style>{`.yearbook-preview-dark { color-scheme: dark; color: #e2e8f0; } .yearbook-preview-dark .bg-white { background-color: #172338 !important; } .yearbook-preview-dark .bg-\\[\\#f7f8fb\\] { background-color: #0b1220 !important; } .yearbook-preview-dark .text-slate-900, .yearbook-preview-dark .text-slate-800, .yearbook-preview-dark .text-slate-700 { color: #e2e8f0 !important; } .yearbook-preview-dark .text-slate-600, .yearbook-preview-dark .text-slate-500, .yearbook-preview-dark .text-slate-400 { color: #a8b5c8 !important; } .yearbook-preview-dark .border-slate-200, .yearbook-preview-dark .border-slate-300 { border-color: #334155 !important; } .yearbook-preview-dark .bg-blue-50 { background-color: #1e3a5f !important; } .yearbook-preview-dark .text-blue-700 { color: #93c5fd !important; } .yearbook-preview-dark .hover\\:border-blue-300:hover { border-color: #60a5fa !important; } .yearbook-preview-dark .ring-offset-white { --tw-ring-offset-color: #0b1220 !important; } .yearbook-preview-dark input, .yearbook-preview-dark textarea, .yearbook-preview-dark select { color-scheme: dark; }`}</style>
            <div className={`flex items-center justify-between gap-3 border-b px-5 py-3 ${previewDarkMode ? "border-slate-700 bg-[#172338]" : "border-slate-200 bg-white"}`}>
              <div className="flex min-w-0 items-center gap-2">{organizationLogo ? <img src={organizationLogo} alt={`${organizationName} logo`} className="h-10 w-10 shrink-0 rounded-lg object-cover" /> : <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0b2450] text-xs font-bold uppercase text-white">{organizationName.trim().charAt(0) || "O"}</div>}<span className="truncate text-base font-semibold tracking-tight">{organizationName}</span></div>
              {isPublicRoute && !isOrganizationAccount && <button type="button" onClick={() => workspaceUser?.id ? void handleSaveToLibrary() : setLocation("/login")} disabled={librarySaving || librarySaved} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-white/15 bg-slate-950/40 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/10 disabled:cursor-default disabled:opacity-70" data-testid="button-save-yearbuk-to-library">
                <Library className="h-4 w-4" />
                {librarySaving ? "Saving…" : librarySaved ? "Saved to Library" : librarySaveFailed ? "Try again" : "Save to Library"}
              </button>}
            </div>
            <div className="flex-1 p-4 sm:p-6 lg:p-8 xl:p-10">
              <div className={`mx-auto w-full max-w-[1100px] ${(isPublicRoute || previewMode === "desktop") ? "lg:max-w-[1500px] xl:max-w-[1600px]" : ""}`}>
              <div className="min-w-0">
              {selectedNode ? (
                <>
                  {!(selectedNode.kind === "user" && selectedNodeInGraduatingSet) && <button type="button" onClick={() => setSelectedNodeId(selectedParentFolderId)} className="mb-4 text-xs font-medium text-blue-700 hover:underline">← Back to experience</button>}
                  {selectedNode.kind === "folder" && selectedNode.folderType === "graduating-set" ? (
                    <div className={`relative mb-6 flex aspect-video w-full flex-col justify-between overflow-hidden rounded-2xl border px-4 py-4 sm:px-7 sm:py-6 ${previewDarkMode ? "border-amber-200/20 bg-gradient-to-br from-[#182a43] via-[#142238] to-[#253047]" : "border-amber-300/70 bg-gradient-to-br from-[#fffdf6] via-[#f8f1df] to-[#e9edf5]"}`}>
                      {selectedNode.imageUrl && <img src={selectedNode.imageUrl} alt="Graduating set group photograph" className="absolute inset-0 h-full w-full object-cover" />}
                      {selectedNode.imageUrl && <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#081a33]/75 via-[#102746]/55 to-[#081a33]/80" />}
                      <div className={`pointer-events-none absolute -right-5 -top-8 ${selectedNode.imageUrl ? "text-white opacity-[0.12]" : "opacity-[0.08]"}`}><GraduationCap className="h-40 w-40 rotate-[-14deg]" /></div>
                      <div className="relative flex min-h-0 items-start gap-3 sm:gap-4 lg:gap-6"><div className="h-10 w-10 shrink-0 overflow-hidden sm:h-14 sm:w-14 lg:h-20 lg:w-20">{organizationLogo ? <img src={organizationLogo} alt={`${organizationName} logo`} className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center bg-[#0b2450] text-sm font-bold uppercase text-white lg:text-xl">{organizationName.trim().charAt(0) || "O"}</div>}</div><div ref={graduatingTitleContainerRef} className="min-w-0 flex-1 pt-0.5"><div className={`mb-1.5 flex items-center gap-2 text-[9px] font-bold uppercase tracking-[0.18em] sm:mb-2 sm:text-[10px] sm:tracking-[0.2em] lg:text-xs lg:tracking-[0.22em] ${selectedNode.imageUrl || previewDarkMode ? "text-amber-200" : "text-[#94702f]"}`}>{selectedNode.graduatingSetLabel ?? "Graduating set"}</div><h2 style={{ fontSize: `${graduatingTitleFontSize}px` }} className={`max-w-full whitespace-nowrap font-bold leading-[1.1] tracking-tight ${selectedNode.imageUrl || previewDarkMode ? "text-white" : "text-[#172943]"}`}>{selectedNode.name}</h2><p className={`mt-1.5 max-w-xl leading-relaxed [@media(orientation:portrait)]:hidden sm:mt-2 ${((selectedNode.graduatingSetDescription ?? "A celebration of the people, memories and moments that made this journey unforgettable.").length > 135) ? "text-[9px] sm:text-[10px] lg:text-xs" : (selectedNode.graduatingSetDescription ?? "A celebration of the people, memories and moments that made this journey unforgettable.").length > 90 ? "text-[9px] sm:text-xs lg:text-sm" : "text-[10px] sm:text-sm lg:text-base"} ${selectedNode.imageUrl || previewDarkMode ? "text-white/90" : "text-slate-600"}`}>{selectedNode.graduatingSetDescription ?? "A celebration of the people, memories and moments that made this journey unforgettable."}</p></div></div>
                      <div className={`relative mt-3 flex items-center gap-2 border-t pt-2.5 text-[8px] font-semibold uppercase tracking-[0.16em] sm:mt-5 sm:pt-4 sm:text-[9px] sm:tracking-[0.2em] ${selectedNode.imageUrl || previewDarkMode ? "border-white/25 text-amber-100/80" : "border-[#b99a5b]/30 text-[#8c713e]"}`}><span className="h-px w-5 bg-current opacity-60 sm:w-7" /> {selectedNode.graduatingSetFooter ?? "The graduating class"} <span className="h-px flex-1 bg-current opacity-20" /></div>
                    </div>
                  ) : selectedNode.kind === "folder" && selectedNode.folderType !== "graduating-set" ? (
                    <div className={`relative mb-6 flex aspect-video w-full flex-col justify-between overflow-hidden bg-slate-100 px-4 py-4 sm:px-7 sm:py-6 ${previewDarkMode ? "bg-slate-800" : "bg-slate-100"}`}>
                      {selectedNode.imageUrl && <img src={selectedNode.imageUrl} alt="Group photograph" className="absolute inset-0 h-full w-full object-cover" />}
                      {selectedNode.imageUrl && <div className="pointer-events-none absolute inset-0 bg-black/40" />}
                      <div ref={graduatingTitleContainerRef} className="relative min-w-0">
                        <p className={`text-[9px] font-semibold uppercase tracking-[0.18em] sm:text-xs ${selectedNode.imageUrl ? "text-white" : previewDarkMode ? "text-slate-300" : "text-slate-600"}`}>{organizationName.toUpperCase()}</p>
                        <h2 style={{ fontSize: `${graduatingTitleFontSize}px` }} className={`mt-1 max-w-full whitespace-nowrap font-bold leading-[1.1] tracking-tight ${selectedNode.imageUrl ? "text-white" : previewDarkMode ? "text-white" : "text-slate-900"}`}>{selectedNode.name}</h2>
                      </div>
                      <div className={`relative border-t pt-2.5 text-[9px] font-semibold uppercase tracking-[0.14em] sm:pt-4 sm:text-xs ${selectedNode.imageUrl ? "border-white/50 text-white" : previewDarkMode ? "border-slate-500 text-slate-300" : "border-slate-300 text-slate-600"}`}>{selectedNode.graduatingSetFooter ?? ""}</div>
                    </div>
                  ) : <div className="mb-5"><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-700">{kindLabel(selectedNode.kind, selectedNode.folderType)}</p></div>}
                  {selectedNode.kind === "folder" ? (
                    <div className="flex w-full flex-col items-center gap-6">
  {selectedNode.children.length ? <>
    {selectedNode.children.some((item) => item.kind === "user") && <div className="flex w-full flex-wrap justify-center gap-x-4 gap-y-5 sm:gap-x-6">
      {[...selectedNode.children].filter((item) => item.kind === "user").sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })).map((item) => {
        const Icon = kindIcon(item.kind);
        return <button key={item.id} type="button" onClick={() => setSelectedNodeId(item.id)} aria-label={"Open " + item.name} className="flex min-w-[96px] max-w-[120px] flex-[1_1_96px] flex-col items-center gap-2 text-center">
          <div className={"flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-blue-700 sm:h-24 sm:w-24 " + (selectedNode.folderType === "graduating-set" ? "border-2 border-[#c9a34a] shadow-[0_0_0_2px_rgba(201,163,74,0.18)]" : "")}>
            {item.imageUrl ? <img src={item.imageUrl} alt="" className="h-full w-full rounded-full object-cover" /> : <Icon className="h-7 w-7" />}
          </div>
          <span className="w-full break-words text-xs font-semibold leading-snug text-slate-800 sm:text-sm">{item.name}</span>
          {item.subtitle && !["Member", "Student"].includes(item.subtitle) && <span className="-mt-1 w-full break-words text-[10px] leading-snug text-slate-500 sm:text-xs">{item.subtitle}</span>}
        </button>;
      })}
    </div>}
    {selectedNode.children.some((item) => item.kind === "folder") && <div className="flex w-full flex-wrap justify-center gap-x-4 gap-y-5 sm:gap-x-6">
      {[...selectedNode.children].filter((item) => item.kind === "folder").sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })).map((item) => {
        const Icon = kindIcon(item.kind);
        const isGraduatingSetCard = item.folderType === "graduating-set";
        return <button key={item.id} type="button" onClick={() => setSelectedNodeId(item.id)} aria-label={"Open " + item.name} className={"flex w-[260px] max-w-full flex-[1_1_240px] flex-row items-center gap-3 rounded-xl border bg-white p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md " + (isGraduatingSetCard ? "border-[#c9a34a] shadow-[0_0_0_1px_rgba(201,163,74,0.18)]" : "border-slate-200 hover:border-blue-300")}>
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-blue-50 text-blue-700">
            {item.imageUrl ? <img src={item.imageUrl} alt={item.name + " logo"} className="h-full w-full object-cover" /> : <Icon className="h-8 w-8" />}
          </div>
          <span className="min-w-0 flex-1 break-words text-left text-xs font-semibold leading-snug text-slate-800 sm:text-sm">{item.name}</span>
        </button>;
      })}
    </div>}
    {selectedNode.children.some((item) => item.kind === "image") && <div className="flex w-full flex-wrap justify-center gap-x-4 gap-y-5 sm:gap-x-6">{selectedNode.children.filter((item) => item.kind === "image").map((item) => <div key={item.id} className="flex min-w-0 w-full max-w-[240px] flex-[1_1_190px] flex-col items-center gap-2 text-center"><button type="button" onClick={() => item.imageUrl && openImageLightbox(item.imageUrl)} aria-label={"View full image for " + item.name} className="aspect-square w-full overflow-hidden rounded-lg bg-slate-100"><img src={item.imageUrl || ""} alt={item.name || "Yearbook image"} className="h-full w-full object-cover" /></button><span className="w-full break-words text-xs font-semibold leading-snug text-slate-800 sm:text-sm">{item.name}</span></div>)}</div>}
    {selectedNode.children.some((item) => item.kind === "memory") && <div className="flex w-full flex-wrap justify-center gap-x-4 gap-y-5 sm:gap-x-6">
      {[...selectedNode.children].filter((item) => item.kind === "memory").sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })).map((item) => {
        const graduatingMemory = selectedNode.folderType === "graduating-set";
        return <div key={item.id} className="flex w-full max-w-[280px] flex-col items-center gap-2 text-center">
          <div className="relative w-full">
            <button type="button" onClick={() => item.imageUrl && openImageLightbox(item.imageUrl)} aria-label={"View full image for " + item.name} disabled={!item.imageUrl} className={(graduatingMemory ? "aspect-video" : "aspect-square") + " w-full overflow-hidden rounded-lg bg-slate-100 " + (graduatingMemory ? "border-2 border-[#c9a34a] shadow-[0_0_0_2px_rgba(201,163,74,0.18)]" : "border border-slate-200")}>{item.imageUrl ? <img src={item.imageUrl} alt={item.name} className="h-full w-full object-cover" /> : <div className="flex h-full w-full items-center justify-center text-blue-700"><Images className="h-7 w-7" /></div>}</button>
            {!isPublicRoute && item.imageUrl && <button type="button" onClick={(event) => { event.stopPropagation(); setContent((current) => removeFromTree(current, item.id)); }} className="absolute right-2 top-2 rounded-md bg-black/70 px-2 py-1 text-[10px] text-white hover:bg-red-600">Remove image</button>}
          </div>
          <button type="button" onClick={() => setSelectedNodeId(item.id)} className="w-full break-words text-xs font-semibold leading-snug text-slate-800 hover:text-blue-700 sm:text-sm">{item.name}</button>
          {item.subtitle && <span className="-mt-1 w-full break-words text-[10px] leading-snug text-slate-500 sm:text-xs">{item.subtitle}</span>}
        </div>;
      })}
    </div>}
  </> : <div className={"w-full rounded-2xl border border-dashed p-9 text-center " + (selectedNode.folderType === "graduating-set" ? (previewDarkMode ? "border-amber-200/25 bg-[#172338] text-slate-300" : "border-amber-300/70 bg-white/70 text-slate-600") : "border-slate-300 bg-white")}>{selectedNode.folderType === "graduating-set" ? <><div className={"mx-auto flex h-12 w-12 items-center justify-center rounded-full " + (previewDarkMode ? "bg-amber-100/10 text-amber-200" : "bg-[#f5ecd8] text-[#9a742f]")}><GraduationCap className="h-6 w-6" /></div><p className={"mt-3 text-sm font-semibold " + (previewDarkMode ? "text-slate-100" : "text-[#263a55]")}>The celebration starts here</p></> : <><FolderOpen className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-2 text-sm font-semibold text-slate-600">This folder is empty</p></>}</div>}
</div>
                  ) : selectedNode.kind === "user" && selectedNodeInGraduatingSet ? (
                    <div className={previewMode === "mobile" ? "-mx-4 w-[calc(100%+2rem)] max-w-none sm:-mx-6 sm:w-[calc(100%+3rem)]" : "mx-auto w-full max-w-5xl"}>
                      <div className={"flex flex-col overflow-hidden " + (previewMode === "mobile" ? "h-[min(680px,calc(100dvh-12rem))] min-h-[480px]" : "min-h-[680px]") + " " + (previewDarkMode ? "text-white" : "text-slate-900")}>
                        <div className="relative aspect-[4/3] h-auto w-full min-w-0 shrink-0 overflow-hidden bg-slate-900">
                          {selectedNode.graduationImageUrl ? <img src={selectedNode.graduationImageUrl} alt={`${selectedNode.name} in graduation attire`} className="absolute inset-0 h-full w-full object-cover object-top" loading="eager" /> : <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#18345b] to-[#526d91]"><UserRound className="h-20 w-20 text-white/45" /></div>}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                          <button type="button" onClick={() => setSelectedNodeId(selectedParentFolderId)} aria-label="Back to experience" className="absolute left-4 top-4 rounded-full bg-black/50 p-2 text-white backdrop-blur-sm hover:bg-black/70"><ArrowLeft className="h-4 w-4" /></button>
                          <button type="button" onClick={() => setProfileMenuOpen((open) => !open)} aria-label="Open profile menu" aria-expanded={profileMenuOpen} className="absolute right-4 top-4 rounded-full bg-black/50 p-2 text-white backdrop-blur-sm hover:bg-black/70"><Menu className="h-4 w-4" /></button>
                          {profileMenuOpen && <div className="absolute right-4 top-14 z-20 w-40 rounded-xl border border-white/15 bg-[#101827]/95 p-1 text-white shadow-xl"><button type="button" onClick={() => { changeProfileTab("contact"); setProfileMenuOpen(false); }} className="block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-white/10">Contact</button><button type="button" onClick={() => { changeProfileTab("autobiography"); setProfileMenuOpen(false); }} className="block w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-white/10">Profile</button></div>}
                          <div className="absolute inset-x-0 bottom-3 px-4 text-center"><h2 className="text-lg font-bold text-white drop-shadow-lg">{selectedNode.name}</h2>{selectedNode.subtitle && <p className="mt-0.5 text-xs text-white/85">{selectedNode.subtitle}</p>}</div>
                        </div>
                        <div className={"relative mx-auto flex w-full max-w-3xl shrink-0 gap-0 border-b px-4 " + (previewDarkMode ? "border-slate-700" : "border-slate-200")}>
                          <span aria-hidden="true" className="pointer-events-none absolute bottom-0 left-4 h-0.5 w-[calc(50%-1rem)] bg-blue-600 transition-transform duration-200 ease-out motion-reduce:transition-none" style={{ transform: profileTab === "autobiography" ? "translateX(100%)" : "translateX(0)" }} />
                          <button type="button" aria-pressed={profileTab === "contact"} onClick={() => changeProfileTab("contact")} className={"flex-1 border-b-2 border-transparent py-2 text-xs transition-colors duration-150 motion-reduce:transition-none " + (profileTab === "contact" ? "font-bold text-blue-600" : "text-slate-500 hover:text-slate-700")}>Contact</button>
                          <button type="button" aria-pressed={profileTab === "autobiography"} onClick={() => changeProfileTab("autobiography")} className={"flex-1 border-b-2 border-transparent py-2 text-xs transition-colors duration-150 motion-reduce:transition-none " + (profileTab === "autobiography" ? "font-bold text-blue-600" : "text-slate-500 hover:text-slate-700")}>Profile</button>
                        </div>
                        <div className={"min-h-0 flex-1 overflow-y-auto p-4 " + (previewDarkMode ? "bg-[#101827]" : "bg-white")}>
                          <div className={"mx-auto w-full max-w-3xl transition-opacity duration-150 ease-out motion-reduce:transition-none " + (profileContentVisible ? "opacity-100" : "opacity-0")} aria-live="polite">
                          {profileTab === "contact" ? <div className={isPublicRoute ? "grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3" : previewMode === "desktop" ? "grid grid-cols-2 gap-3" : "space-y-2"}>
                            {selectedNode.instagram && <a href={"https://instagram.com/" + selectedNode.instagram.replace(/^@/, "")} target="_blank" rel="noreferrer" className="flex w-full items-center gap-2 rounded-lg bg-zinc-800 px-4 py-2.5 text-sm text-white shadow-sm hover:bg-zinc-700"><Instagram className="h-4 w-4" /><span className="truncate font-medium">{selectedNode.instagram}</span></a>}
                            {selectedNode.whatsapp && <a href={"https://wa.me/" + selectedNode.whatsapp.replace(/\D/g, "")} target="_blank" rel="noreferrer" className="flex w-full items-center gap-2 rounded-lg bg-zinc-800 px-4 py-2.5 text-sm text-white shadow-sm hover:bg-zinc-700"><MessageCircle className="h-4 w-4" /><span className="font-medium">WhatsApp</span></a>}
                            {selectedNode.tiktok && <a href={"https://tiktok.com/@" + selectedNode.tiktok.replace(/^@/, "")} target="_blank" rel="noreferrer" className="flex w-full items-center gap-2 rounded-lg bg-zinc-800 px-4 py-2.5 text-sm text-white shadow-sm hover:bg-zinc-700"><Music2 className="h-4 w-4" /><span className="font-medium">TikTok</span></a>}
                            {selectedNode.snapchat && <a href={"https://snapchat.com/add/" + selectedNode.snapchat.replace(/^@/, "")} target="_blank" rel="noreferrer" className="flex w-full items-center gap-2 rounded-lg bg-zinc-800 px-4 py-2.5 text-sm text-white shadow-sm hover:bg-zinc-700"><Ghost className="h-4 w-4" /><span className="font-medium">Snapchat</span></a>}
                            {selectedNode.facebook && <a href={"https://facebook.com/" + selectedNode.facebook} target="_blank" rel="noreferrer" className="flex w-full items-center gap-2 rounded-lg bg-zinc-800 px-4 py-2.5 text-sm text-white shadow-sm hover:bg-zinc-700"><Facebook className="h-4 w-4" /><span className="font-medium">Facebook</span></a>}
                            {selectedNode.email && <a href={"mailto:" + selectedNode.email} className="flex w-full items-center gap-2 rounded-lg bg-zinc-800 px-4 py-2.5 text-sm text-white shadow-sm hover:bg-zinc-700"><Mail className="h-4 w-4" /><span className="truncate font-medium">E-mail</span></a>}
                            {!selectedNode.instagram && !selectedNode.whatsapp && !selectedNode.tiktok && !selectedNode.snapchat && !selectedNode.facebook && !selectedNode.email && <p className="py-8 text-center text-xs text-slate-500">No contact details added yet.</p>}
                          </div> : <div className={"space-y-5 " + (previewDarkMode ? "text-slate-200" : "text-slate-700")}>
                            {(selectedNode.autobiography || selectedNode.description) && <div className="whitespace-pre-wrap text-sm leading-relaxed">{selectedNode.autobiography ?? selectedNode.description}</div>}
                            {activeMemberFields.length ? (isPublicRoute ? <div className="space-y-4">{activeMemberFields.map((field) => {
                              const answer = profileResponses[selectedNode.id]?.[field.id] || "";
                              return <div key={field.id} className="space-y-1.5">
                                <div>
                                  <p className={"font-serif text-xs font-semibold uppercase tracking-wider " + (previewDarkMode ? "text-white" : "text-slate-800")}>{field.label}</p>
                                  <div aria-hidden="true" className="mt-2 space-y-1">
                                    <div className={"h-px w-full bg-gradient-to-r " + (previewDarkMode ? "from-blue-300/55 via-blue-300/15 to-transparent" : "from-blue-700/45 via-slate-300/70 to-transparent")} />
                                    <div className={"h-px w-9 " + (previewDarkMode ? "bg-blue-300/55" : "bg-blue-700/45")} />
                                  </div>
                                </div>
                                <p className="whitespace-pre-wrap text-sm leading-relaxed">{answer ? formatProfileDate(answer) : "-"}</p>
                              </div>;
                            })}</div> : <ProfileInlineEditor
                              key={selectedNode.id}
                              fields={activeMemberFields}
                              profileNodeId={selectedNode.id}
                              schoolId={schoolId}
                              bookId={bookId}
                              workspaceUser={workspaceUser}
                              initialAnswers={profileResponses[selectedNode.id] || EMPTY_PROFILE_ANSWERS}
                              darkMode={previewDarkMode}
                              onSaved={handleProfileAnswersSaved}
                              onAnswersChange={handleProfileAnswersChanged}
                            />) : null}
                            
                            {!selectedNode.autobiography && !selectedNode.description && !activeMemberFields.length && <p className="text-sm text-slate-500">No profile details added yet.</p>}
                          </div>}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : <div className={previewMode === "mobile" ? "-mx-4 w-[calc(100%+2rem)] max-w-none sm:-mx-6 sm:w-[calc(100%+3rem)]" : "mx-auto w-full max-w-xl"}><div className={"w-full overflow-hidden rounded-none border-0 bg-transparent px-4 py-5 text-left shadow-none sm:px-6 " + (selectedNode.kind === "memory" ? "flex min-h-0 flex-col items-center gap-4 text-center" : "flex aspect-[4/3] items-center gap-4 sm:gap-6")}>{selectedNode.imageUrl ? <div className={(selectedNode.kind === "memory" ? "w-full max-h-[70vh]" : "h-28 w-28 sm:h-36 sm:w-36") + " shrink-0 overflow-hidden rounded-lg"}><img src={selectedNode.imageUrl} alt={selectedNode.name} className={selectedNode.kind === "memory" ? "block h-auto w-full max-h-[70vh] object-contain" : "h-full w-full object-cover"} /></div> : <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700">{(() => { const Icon = kindIcon(selectedNode.kind); return <Icon className="h-7 w-7" />; })()}</div>}<div className={selectedNode.kind === "memory" ? "w-full min-w-0" : "min-w-0 flex-1"}><p className="text-base font-bold text-slate-800">{selectedNode.name}</p>{selectedNode.subtitle && <p className="mt-1 text-xs text-slate-500">{selectedNode.subtitle}</p>}{selectedNode.description && <p className="mt-3 line-clamp-4 text-sm leading-relaxed text-slate-600">{selectedNode.description}</p>}</div></div></div>}
                </>
              ) : (
                <>
                  <div className="mb-5"><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-700">{introEyebrow}</p><h2 className="mt-1 text-xl font-bold sm:text-2xl">{introHeading}</h2></div>
                  <div className={previewMode === "desktop" ? "grid gap-8 xl:gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-start" : "space-y-7"}>
                    <div className={previewMode === "mobile" ? "-mx-4 w-[calc(100%+2rem)] max-w-none sm:-mx-6 sm:w-[calc(100%+3rem)]" : "w-full"}>
                      <button type="button" onClick={() => { if (!isPublicRoute) { setSelected("cover"); setSelectedNodeId(null); } }} aria-label={isPublicRoute ? "Featured cover" : "Edit featured cover image"} className={`group relative block aspect-square w-full overflow-hidden rounded-none bg-[#102b50] text-left text-white ${!isPublicRoute && selected === "cover" ? "ring-2 ring-blue-500 ring-offset-2 ring-offset-white" : ""}`}>
                        {featuredSlides.map((slide, index) => <img key={slide.id} src={slide.imageUrl} alt="" aria-hidden="true" decoding="async" loading={index === featuredSlideIndex ? "eager" : "lazy"} fetchPriority={index === featuredSlideIndex ? "high" : "auto"} className={`absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-1000 ease-in-out motion-reduce:duration-200 ${index === featuredSlideIndex ? "scale-[1.035] opacity-100" : "scale-100 opacity-0"}`} />)}
                        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06152e]/95 via-[#102c52]/20 to-transparent" />
                        {!featuredSlides.length && <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-br from-[#1c3d70] to-[#426a98]" />}
                        {(featuredTitle.trim() || featuredDescription.trim()) && <div className="absolute inset-x-0 bottom-0 z-10 space-y-2 px-5 pb-[1px] pt-16 text-center sm:px-8 sm:pb-[7px]">
                          {featuredTitle.trim() && <h3 className={`font-semibold tracking-tight drop-shadow-md text-2xl sm:text-3xl ${previewMode === "desktop" ? "lg:text-4xl xl:text-5xl" : ""}`} style={{ fontFamily: featuredTitleFont, color: featuredTitleColor }}>{featuredTitle}</h3>}
                          {featuredDescription.trim() && <p className={`mx-auto max-w-2xl text-sm font-medium leading-relaxed text-white/90 drop-shadow sm:text-base ${previewMode === "desktop" ? "lg:text-lg" : ""}`}>{featuredDescription}</p>}
                        </div>}
                      </button>
                    </div>
                    <div className={previewMode === "desktop" ? "min-w-0" : ""}><div className={`mb-4 flex items-center justify-between ${previewMode === "desktop" ? "lg:mb-5" : ""}`}><div><p className={`font-bold ${previewMode === "desktop" ? "text-xl lg:text-2xl" : "text-sm"}`}>Explore</p> </div><Layers3 className={`shrink-0 text-blue-700 ${previewMode === "desktop" ? "h-6 w-6 lg:h-7 lg:w-7" : "h-5 w-5"}`} /></div>
                      {content.length ? <div className="flex flex-wrap items-start justify-center gap-4 lg:gap-5">{[...content].sort((a, b) => { const aIsImage = (a.kind === "image" || a.kind === "memory") && !!a.imageUrl; const bIsImage = (b.kind === "image" || b.kind === "memory") && !!b.imageUrl; return Number(aIsImage) - Number(bIsImage); }).map((item) => { const Icon = kindIcon(item.kind); if ((item.kind === "image" || item.kind === "memory") && item.imageUrl) return <div key={item.id} className={`relative flex min-w-0 w-full flex-col items-center gap-2 text-center ${previewMode === "mobile" ? "max-w-[180px] flex-[1_1_140px]" : "max-w-[280px] flex-[1_1_220px]"}`}><button type="button" onClick={() => openImageLightbox(item.imageUrl!)} aria-label={"View full image for " + item.name} className="aspect-square w-full overflow-hidden rounded-lg bg-slate-100 transition-transform duration-200 ease-out hover:scale-[1.01] active:scale-[0.99]"><img src={item.imageUrl} alt={item.name || "Yearbook image"} className="h-full w-full object-cover" /></button>{!isPublicRoute && <button type="button" onClick={(event) => { event.stopPropagation(); setContent((current) => removeFromTree(current, item.id)); }} className="absolute right-2 top-2 rounded-md bg-black/70 px-2 py-1 text-[10px] text-white hover:bg-red-600">Remove image</button>}<span className="w-full break-words text-xs font-semibold leading-snug text-slate-800 sm:text-sm">{item.name}</span></div>; return <button key={item.id} type="button" onClick={() => setSelectedNodeId(item.id)} className={`flex w-full items-center gap-3 rounded-xl border bg-white p-3 text-left shadow-sm ${item.kind === "folder" && item.folderType === "graduating-set" ? "border-[#c9a34a] shadow-[0_0_0_1px_rgba(201,163,74,0.22)] hover:border-[#b58b32]" : "border-slate-200 hover:border-blue-300"} ${previewMode === "desktop" ? "lg:gap-4 lg:p-4" : ""}`}><div className={`flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden bg-blue-50 text-blue-700 ${item.kind === "user" ? "rounded-full" : "rounded-lg"} ${previewMode === "desktop" ? "lg:h-12 lg:w-12" : ""}`}>{item.imageUrl ? <img src={item.imageUrl} alt="" className={`h-full w-full object-cover ${item.kind === "user" ? "rounded-full" : ""}`} /> : <Icon className="h-5 w-5" />}</div><span className="min-w-0 flex-1"><span className={`block font-semibold text-slate-700 ${previewMode === "desktop" ? "lg:text-sm" : "text-xs"}`}>{item.name}</span><span className={`mt-1 block text-slate-400 ${previewMode === "desktop" ? "lg:text-xs" : "text-[10px]"}`}>{kindLabel(item.kind, item.folderType) && <>{kindLabel(item.kind, item.folderType)}{item.kind === "folder" ? ` · ${item.children.length} items` : ""}</>}</span></span><ChevronRight className={`shrink-0 text-slate-400 ${previewMode === "desktop" ? "h-5 w-5" : "h-4 w-4"}`} /></button>; })}</div> : <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-400">Your organization has not added any content yet.</div>}
                    </div>
                  </div>
                </>
              )}
              </div>
              </div>
            </div>
            <div className={`mt-auto border-t px-5 py-4 text-center text-[10px] ${previewDarkMode ? "border-slate-700 bg-[#172338] text-slate-400" : "border-slate-200 bg-white text-slate-400"}`}>Created with Yearbuk</div>
          </div></div>
        </main>

        {!isPublicRoute && <aside className={(previewMode === "mobile" ? "relative flex w-full flex-col self-stretch overflow-visible" : "sticky top-4 flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col self-start overflow-hidden") + " rounded-2xl border border-white/10 bg-white/[0.045]"}>
          <div className="flex shrink-0 items-center gap-2 border-b border-white/10 px-4 py-3"><Settings2 className="h-4 w-4 text-blue-200" /><div><p className="text-sm font-semibold">Properties</p></div></div>
          <div className={(previewMode === "mobile" ? "space-y-4 p-4" : "min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4")}>
            {selectedNode ? (
              <>
                <div><p className="text-xs font-semibold text-blue-100">Selected item</p><p className="mt-1 text-sm font-medium">{selectedNode.name}</p><p className="mt-1 text-xs text-white/45">{kindLabel(selectedNode.kind, selectedNode.folderType)}</p></div>
                {selectedNode.kind === "folder" && <div className="grid grid-cols-2 gap-2"><button type="button" aria-label="Add student" title="Add student" onClick={() => void openContentDialog("user", selectedNode.id)} className="flex flex-col items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-2.5 text-white/75 transition hover:bg-white/10"><UserRound className="h-5 w-5" /><Plus className="h-3.5 w-3.5" /></button><button type="button" aria-label="Add photo or memory" title="Add photo or memory" onClick={() => void openContentDialog("memory", selectedNode.id)} className="flex flex-col items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-2.5 text-white/75 transition hover:bg-white/10"><Image className="h-5 w-5" /><Plus className="h-3.5 w-3.5" /></button><button type="button" aria-label="Add Graduation set" title="Add Graduation set" onClick={() => { setAdding(true); setNewKind("folder"); setNewFolderType("graduating-set"); setNewName(""); setSelected("groups"); }} className="flex flex-col items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-2.5 text-white/75 transition hover:bg-white/10"><GraduationCap className="h-5 w-5" /><Plus className="h-3.5 w-3.5" /></button><button type="button" aria-label="Add group" title="Add group" onClick={() => { setAdding(true); setNewKind("folder"); setNewFolderType("class"); setNewName(""); setSelected("groups"); }} className="flex flex-col items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-2.5 text-white/75 transition hover:bg-white/10"><Users className="h-5 w-5" /><Plus className="h-3.5 w-3.5" /></button></div>}
                {renaming ? <div className="space-y-2"><input autoFocus value={renameValue} onChange={(event) => setRenameValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") saveRename(); }} className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none focus:border-blue-300/50" /><div className="flex gap-2"><button type="button" onClick={saveRename} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold"><Check className="h-3.5 w-3.5" /> Save name</button><button type="button" onClick={() => setRenaming(false)} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60">Cancel</button></div></div> : <button type="button" onClick={() => { setRenameValue(selectedNode.name); setRenaming(true); }} className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-xs text-white/75 hover:bg-white/10"><Pencil className="h-3.5 w-3.5" /> Rename item</button>}
                <button type="button" onClick={() => { setContent((current) => removeFromTree(current, selectedNode.id)); setSelectedNodeId(null); setRenaming(false); }} className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-300/15 bg-red-500/5 px-3 py-2.5 text-xs text-red-200/80 hover:bg-red-500/10"><Trash2 className="h-3.5 w-3.5" /> Delete item and its contents</button>
                {selectedNode.kind === "folder" && selectedNode.folderType !== "graduating-set" && <div className="space-y-3 rounded-xl border border-white/10 bg-black/10 p-3">
                  <p className="text-xs font-semibold text-blue-100">Group banner</p>
                  <div className="space-y-2"><span className="text-[11px] font-medium text-white/60">Group photograph</span>{selectedNode.imageUrl ? <div className="relative aspect-video overflow-hidden"><img src={selectedNode.imageUrl} alt="Group photo" className="h-full w-full object-cover" /><button type="button" onClick={() => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, imageUrl: null })))} className="absolute right-2 top-2 rounded-md bg-black/70 px-2 py-1 text-[10px] text-white hover:bg-red-600">Remove image</button></div> : <label className="flex aspect-video cursor-pointer flex-col items-center justify-center gap-2 border border-dashed border-white/20 bg-black/10 text-white/60 transition hover:bg-white/5"><Image className="h-6 w-6 text-white/50" /><span className="text-xs">Upload group photo</span><input type="file" accept="image/*" className="sr-only" onChange={(event) => { handleGraduatingSetImage(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>}</div>
                  <div className="space-y-1.5"><label className="text-[11px] font-medium text-white/60" htmlFor="class-banner-caption">Bottom caption</label><input id="class-banner-caption" value={selectedNode.graduatingSetFooter ?? ""} onChange={(event) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, graduatingSetFooter: event.target.value })))} placeholder="Add a caption" className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none focus:border-blue-300/40" /></div>
                </div>}
                {selectedNode.kind === "folder" && selectedNode.folderType === "graduating-set" && <div className="space-y-3 rounded-xl border border-amber-200/15 bg-amber-400/[0.04] p-3">
                  <p className="text-xs font-semibold text-amber-100">Graduating set banner</p>
                  <div className="space-y-2"><span className="text-[11px] font-medium text-white/60">Group photograph</span>{selectedNode.imageUrl ? <div className="relative aspect-video overflow-hidden rounded-lg border border-white/10"><img src={selectedNode.imageUrl} alt="Graduating set group photo" className="h-full w-full object-cover" /><button type="button" onClick={() => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, imageUrl: null })))} className="absolute right-2 top-2 rounded-md bg-black/70 px-2 py-1 text-[10px] text-white hover:bg-red-600">Remove image</button></div> : <label className="flex aspect-video cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-amber-200/25 bg-black/10 text-white/60 transition hover:bg-white/5"><Image className="h-6 w-6 text-amber-200/70" /><span className="text-xs">Upload group photo</span><input type="file" accept="image/*" className="sr-only" onChange={(event) => { handleGraduatingSetImage(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>}</div>
                  <div className="space-y-1.5"><label className="text-[11px] font-medium text-white/60" htmlFor="graduating-set-label">Small label</label><input id="graduating-set-label" value={selectedNode.graduatingSetLabel ?? "Graduating set"} onChange={(event) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, graduatingSetLabel: event.target.value })))} className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none focus:border-amber-200/40" /></div>
                  <div className="space-y-1.5"><div className="flex items-center justify-between gap-2"><label className="text-[11px] font-medium text-white/60" htmlFor="graduating-set-description">Description</label><span className="text-[10px] tabular-nums text-white/40">{(selectedNode.graduatingSetDescription ?? "A celebration of the people, memories and moments that made this journey unforgettable.").length}/180</span></div><textarea id="graduating-set-description" rows={3} maxLength={180} value={selectedNode.graduatingSetDescription ?? "A celebration of the people, memories and moments that made this journey unforgettable."} onChange={(event) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, graduatingSetDescription: event.target.value.slice(0, 180) })))} className="w-full resize-y rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none focus:border-amber-200/40" /><p className="text-[10px] text-white/35">Maximum 180 characters. Longer descriptions use smaller text in the banner.</p></div>
                  <div className="space-y-1.5"><label className="text-[11px] font-medium text-white/60" htmlFor="graduating-set-footer">Bottom caption</label><input id="graduating-set-footer" value={selectedNode.graduatingSetFooter ?? "The graduating class"} onChange={(event) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, graduatingSetFooter: event.target.value })))} className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none focus:border-amber-200/40" /></div>
                </div>}
                {selectedNode.kind === "folder" && selectedNode.folderType === "graduating-set" && <div className="space-y-3 rounded-xl border border-blue-200/15 bg-blue-400/[0.04] p-3">
                  <div><p className="text-xs font-semibold text-blue-100">Default member profile fields</p><p className="mt-1 text-[10px] leading-relaxed text-white/40">These are starting fields copied to new members. Each person's fields can be customized independently.</p></div>
                  {profileTemplates.length > 0 && <div className="space-y-1.5"><p className="text-[10px] font-medium text-white/55">Apply an organization template</p>{profileTemplates.map((template) => <button key={template.id} type="button" onClick={() => applyTemplateToSet(template)} className="flex w-full items-center justify-between rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-left text-[11px] text-white/80 hover:bg-white/10"><span>{template.name}</span><span className="text-white/35">{template.fields.length} fields · Apply</span></button>)}</div>}
                  <div className="space-y-2">{(selectedNode.profileFields || []).map((field) => <div key={field.id} className="space-y-2 rounded-lg border border-white/10 bg-black/10 p-2.5"><input value={field.label} onChange={(event) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, profileFields: (node.profileFields || []).map((item) => item.id === field.id ? { ...item, label: event.target.value } : item) })))} maxLength={80} aria-label="Profile field label" className="w-full rounded-lg border border-white/10 bg-black/20 px-2.5 py-2 text-xs text-white" /><div className="flex items-center gap-2"><select value={field.type} onChange={(event) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, profileFields: (node.profileFields || []).map((item) => item.id === field.id ? { ...item, type: event.target.value as "short-text" | "long-text" | "date" } : item) })))} className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#10264a] px-2 py-2 text-[11px] text-white"><option value="short-text">Short answer</option><option value="long-text">Long answer</option><option value="date">Date</option></select><button type="button" aria-label={"Remove " + field.label} onClick={() => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, profileFields: (node.profileFields || []).filter((item) => item.id !== field.id) })))} className="rounded p-1.5 text-white/35 hover:bg-red-500/10 hover:text-red-200"><Trash2 className="h-3.5 w-3.5" /></button></div></div>)}</div>
                  <div className="space-y-2 rounded-lg border border-white/10 bg-black/10 p-2.5">
                    <input value={setFieldLabel} onChange={(event) => setSetFieldLabel(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") addGraduatingSetField(); }} placeholder="New field name (e.g. Best Moment)" maxLength={80} className="w-full rounded-lg border border-white/10 bg-black/20 px-2.5 py-2 text-xs text-white outline-none placeholder:text-white/30" />
                    <div className="grid grid-cols-2 gap-2"><select value={setFieldType} onChange={(event) => setSetFieldType(event.target.value as "short-text" | "long-text" | "date")} className="min-w-0 rounded-lg border border-white/10 bg-[#10264a] px-2 py-2 text-[11px] text-white"><option value="short-text">Short answer</option><option value="long-text">Long answer</option><option value="date">Date</option></select></div>
                    <button type="button" onClick={addGraduatingSetField} disabled={!setFieldLabel.trim() || (selectedNode.profileFields || []).length >= 30 || (selectedNode.profileFields || []).some((field) => field.label.trim().toLowerCase() === setFieldLabel.trim().toLowerCase())} className="w-full rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Add field</button>
                  </div>
                </div>}
                
                
                {selectedNode.kind === "user" && selectedNodeInGraduatingSet && <>
                  <div className="space-y-3 rounded-xl border border-blue-200/15 bg-blue-400/[0.04] p-3">
                    <p className="text-xs font-semibold text-blue-100">Graduation photograph</p>
                    {selectedNode.graduationImageUrl ? <div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-white/10"><img src={selectedNode.graduationImageUrl} alt="Graduation attire" className="h-full w-full object-cover" /><button type="button" onClick={() => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, graduationImageUrl: null })))} className="absolute right-2 top-2 rounded-md bg-black/70 px-2 py-1 text-[10px] text-white hover:bg-red-600">Remove image</button></div> : <label className="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-blue-200/25 bg-black/10 text-white/60 transition hover:bg-white/5"><Image className="h-6 w-6 text-blue-200/70" /><span className="text-xs">Upload graduation photograph</span><input type="file" accept="image/*" className="sr-only" onChange={(event) => { handleStudentGraduationImage(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>}
                    
                  </div>
                  {profileTab === "contact" ? (
                  <div className="space-y-3 rounded-xl border border-blue-200/15 bg-blue-400/[0.04] p-3">
                    <p className="text-xs font-semibold text-blue-100">Contact</p>
                  <label className="block space-y-1.5"><span className="text-[11px] text-white/60">Instagram username</span><input value={selectedNode.instagram ?? ""} onChange={(e) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, instagram: e.target.value })))} placeholder="@username" className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white" /></label>
                  <label className="block space-y-1.5"><span className="text-[11px] text-white/60">WhatsApp number</span><input value={selectedNode.whatsapp ?? ""} onChange={(e) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, whatsapp: e.target.value })))} placeholder="Country code + number" className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white" /></label>
                  <label className="block space-y-1.5"><span className="text-[11px] text-white/60">TikTok username</span><input value={selectedNode.tiktok ?? ""} onChange={(e) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, tiktok: e.target.value })))} placeholder="@username" className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white" /></label>
                  <label className="block space-y-1.5"><span className="text-[11px] text-white/60">Snapchat username</span><input value={selectedNode.snapchat ?? ""} onChange={(e) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, snapchat: e.target.value })))} placeholder="Username" className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white" /></label>
                  <label className="block space-y-1.5"><span className="text-[11px] text-white/60">Facebook profile</span><input value={selectedNode.facebook ?? ""} onChange={(e) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, facebook: e.target.value })))} placeholder="Profile name" className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white" /></label>
                  <label className="block space-y-1.5"><span className="text-[11px] text-white/60">E-mail address</span><input type="email" value={selectedNode.email ?? ""} onChange={(e) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, email: e.target.value })))} placeholder="name@example.com" className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white" /></label>
                  
                  </div>
                  ) : (
                    <div className="space-y-3 rounded-xl border border-blue-200/15 bg-blue-400/[0.04] p-3">
                      <div><p className="text-xs font-semibold text-blue-100">This member's profile fields</p><p className="mt-1 text-[10px] leading-relaxed text-white/40">These fields belong only to this person's profile. Changes here will not affect other members.</p></div>
                      {profileTemplates.length > 0 && <div className="space-y-1.5"><p className="text-[10px] font-medium text-white/55">Apply an organization template</p>{profileTemplates.map((template) => <button key={template.id} type="button" onClick={() => applyTemplateToMember(template)} className="flex w-full items-center justify-between rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-left text-[11px] text-white/80 hover:bg-white/10"><span>{template.name}</span><span className="text-white/35">{template.fields.length} fields · Apply</span></button>)}</div>}
                      <div className="space-y-2">{(selectedNode.profileFields || []).map((field) => <div key={field.id} className="space-y-2 rounded-lg border border-white/10 bg-black/10 p-2.5"><input value={field.label} onChange={(event) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, profileFields: (node.profileFields || []).map((item) => item.id === field.id ? { ...item, label: event.target.value } : item) })))} maxLength={80} aria-label="Profile field label" className="w-full rounded-lg border border-white/10 bg-black/20 px-2.5 py-2 text-xs text-white" /><div className="flex items-center gap-2"><select value={field.type} onChange={(event) => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, profileFields: (node.profileFields || []).map((item) => item.id === field.id ? { ...item, type: event.target.value as "short-text" | "long-text" | "date" } : item) })))} className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#10264a] px-2 py-2 text-[11px] text-white"><option value="short-text">Short answer</option><option value="long-text">Long answer</option><option value="date">Date</option></select><button type="button" aria-label={"Remove " + field.label} onClick={() => setContent((current) => updateTree(current, selectedNode.id, (node) => ({ ...node, profileFields: (node.profileFields || []).filter((item) => item.id !== field.id) })))} className="rounded p-1.5 text-white/35 hover:bg-red-500/10 hover:text-red-200"><Trash2 className="h-3.5 w-3.5" /></button></div></div>)}</div>
                      <div className="space-y-2 rounded-lg border border-white/10 bg-black/10 p-2.5"><input value={setFieldLabel} onChange={(event) => setSetFieldLabel(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") addMemberProfileField(); }} placeholder="New field name (e.g. Best Moment)" maxLength={80} className="w-full rounded-lg border border-white/10 bg-black/20 px-2.5 py-2 text-xs text-white outline-none placeholder:text-white/30" /><div className="grid grid-cols-2 gap-2"><select value={setFieldType} onChange={(event) => setSetFieldType(event.target.value as "short-text" | "long-text" | "date")} className="min-w-0 rounded-lg border border-white/10 bg-[#10264a] px-2 py-2 text-[11px] text-white"><option value="short-text">Short answer</option><option value="long-text">Long answer</option><option value="date">Date</option></select></div><button type="button" onClick={addMemberProfileField} disabled={!setFieldLabel.trim() || (selectedNode.profileFields || []).length >= 30 || (selectedNode.profileFields || []).some((field) => field.label.trim().toLowerCase() === setFieldLabel.trim().toLowerCase())} className="w-full rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Add field</button></div>
                    </div>
                  )}
                </>}
                {(selectedNode.kind === "user" || selectedNode.kind === "memory") && <div className="space-y-2 rounded-xl border border-white/10 bg-black/10 p-3"><p className="text-xs font-medium text-white/70">{selectedNode.kind === "user" ? "Person source" : "Memory source"}</p><p className="text-[11px] text-white/40">{selectedNode.source === "connected" ? "This item references existing Yearbuk content." : "This item was added manually in this draft."}</p><button type="button" onClick={() => void openContentDialog(selectedNode.kind as "user" | "memory", findParentFolderId(content, selectedNode.id))} className="w-full rounded-lg border border-white/10 px-3 py-2 text-xs text-white/70 hover:bg-white/5">Replace / choose another</button></div>}
                
                
              </>
            ) : selected === "cover" ? (
              <>
                <div><p className="text-xs font-semibold text-blue-100">Selected element</p><p className="mt-1 text-sm font-medium">Featured cover</p></div>
                <div className="space-y-2"><label className="text-[11px] font-medium text-white/55" htmlFor="intro-eyebrow">Section label</label><input id="intro-eyebrow" value={introEyebrow} onChange={(event) => setIntroEyebrow(event.target.value)} className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none placeholder:text-white/30 focus:border-blue-300/50" placeholder="Enter a section label" /></div>
                <div className="space-y-2"><label className="text-[11px] font-medium text-white/55" htmlFor="intro-heading">Section heading</label><input id="intro-heading" value={introHeading} onChange={(event) => setIntroHeading(event.target.value)} className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none placeholder:text-white/30 focus:border-blue-300/50" placeholder="Enter a heading" /></div>
                <div className="space-y-2"><label className="text-[11px] font-medium text-white/55" htmlFor="featured-title">Featured title</label><input id="featured-title" value={featuredTitle} onChange={(event) => setFeaturedTitle(event.target.value)} className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none placeholder:text-white/30 focus:border-blue-300/50" placeholder="Enter a title" /></div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-2"><span className="text-[11px] font-medium text-white/55">Title font</span><div className="relative">
                    <button type="button" aria-haspopup="listbox" aria-expanded={featuredFontMenuOpen} onClick={() => setFeaturedFontMenuOpen((open) => !open)} className="flex w-full items-center justify-between rounded-lg border border-white/10 bg-[#10264a] px-2.5 py-2.5 text-left text-xs text-white outline-none transition hover:border-white/20 focus:border-blue-300/50">
                      <span style={{ fontFamily: featuredTitleFont }}>{featuredTitleFont.split(",")[0]}</span>
                      <ChevronDown className={`h-3.5 w-3.5 text-white/55 transition-transform ${featuredFontMenuOpen ? "rotate-180" : ""}`} />
                    </button>
                    {featuredFontMenuOpen && <div role="listbox" aria-label="Title font" className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-lg border border-white/15 bg-[#10264a] p-1 shadow-xl">
                      {[
                        { label: "Arial", value: "Arial, sans-serif" },
                        { label: "Courier New", value: "Courier New, monospace" },
                        { label: "Georgia", value: "Georgia, serif" },
                        { label: "Trebuchet MS", value: "Trebuchet MS, sans-serif" },
                      ].map((font) => <button key={font.value} type="button" role="option" aria-selected={featuredTitleFont === font.value} onClick={() => { setFeaturedTitleFont(font.value); setFeaturedFontMenuOpen(false); }} className={`flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-xs transition hover:bg-white/10 ${featuredTitleFont === font.value ? "bg-white/10 text-white" : "text-white/75"}`}>
                        <span style={{ fontFamily: font.value }}>{font.label}</span>
                        {featuredTitleFont === font.value && <Check className="h-3.5 w-3.5 text-blue-200" />}
                      </button>)}
                    </div>}
                  </div></label>
                  <label className="block space-y-2"><span className="text-[11px] font-medium text-white/55">Title colour</span><span className="flex h-[38px] items-center gap-2 rounded-lg border border-white/10 bg-black/15 px-2.5"><input aria-label="Featured title colour" type="color" value={featuredTitleColor} onChange={(event) => setFeaturedTitleColor(event.target.value)} className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0" /><span className="text-[11px] uppercase text-white/65">{featuredTitleColor}</span></span></label>
                </div>
                <div className="space-y-2"><label className="text-[11px] font-medium text-white/55" htmlFor="featured-description">Description</label><textarea id="featured-description" value={featuredDescription} onChange={(event) => setFeaturedDescription(event.target.value)} rows={3} className="w-full resize-y rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none placeholder:text-white/30 focus:border-blue-300/50" placeholder="Add a short description" /></div>
                <div className="space-y-3">
                  <div><p className="text-[11px] font-medium text-white/55">Featured image source</p><p className="mt-1 text-[10px] text-white/35">Add up to ten images to create your featured slideshow.</p></div>
                  <div className="grid grid-cols-3 gap-2">
                    {featuredSlides.map((slide, index) => <div key={slide.id} className="group relative aspect-square overflow-hidden rounded-lg border border-white/15 bg-black/20">
                      <img src={slide.imageUrl} alt={slide.title} className="h-full w-full object-cover" />
                      <span className="absolute bottom-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[9px] text-white">{index + 1}</span>
                      <button type="button" onClick={() => removeFeaturedSlide(slide.id)} aria-label={`Remove featured image ${index + 1}`} className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-white/80 hover:bg-red-600"><X className="h-3 w-3" /></button>
                    </div>)}
                    {featuredSlides.length < 10 && <button type="button" onClick={() => setFeaturedAddDialogOpen(true)} aria-label="Add featured image" className="flex aspect-square items-center justify-center rounded-lg border border-dashed border-blue-300/40 bg-blue-500/[0.06] text-blue-200/80 hover:bg-blue-500/15"><Plus className="h-7 w-7" /></button>}
                  </div>
                  <p className="text-[10px] text-white/35">{featuredSlides.length} of 10 images added{featuredSlides.length === 10 ? " · Slideshow is full" : ""}</p>
                </div>
              </>
            ) : <div><p className="text-xs font-semibold text-blue-100">{selectedSection.label}</p><p className="mt-2 text-xs leading-relaxed text-white/45">Select an item in the content tree to edit its name and structure.</p></div>}
            
          </div>
        </aside>}
      </div>
      {templatesOpen && !isPublicRoute && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="profile-templates-title">
          <div className="max-h-[90dvh] w-full max-w-2xl overflow-hidden rounded-2xl border border-white/15 bg-[#0b1d3c] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4"><div><h2 id="profile-templates-title" className="text-base font-semibold text-white">Profile field templates</h2><p className="mt-1 text-xs text-white/45">Reusable question sets for all your Yearbuk graduating sets.</p></div><button type="button" onClick={() => { setTemplatesOpen(false); setTemplateEditing(false); }} aria-label="Close templates" className="rounded-lg p-2 text-white/50 hover:bg-white/10"><X className="h-4 w-4" /></button></div>
            <div className="max-h-[calc(90dvh-76px)] space-y-4 overflow-y-auto p-5">
              {templateError && <p role="alert" className="rounded-lg border border-red-300/20 bg-red-500/10 p-3 text-xs text-red-200">{templateError}</p>}
              {!templateEditing ? <>
                <div className="flex items-center justify-between gap-3"><p className="text-xs text-white/55">{profileTemplates.length} saved template{profileTemplates.length === 1 ? "" : "s"}</p><button type="button" onClick={() => beginTemplate()} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white"><Plus className="h-3.5 w-3.5" /> Create template</button></div>
                {profileTemplates.length ? <div className="space-y-2">{profileTemplates.map((template) => <div key={template.id} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-white">{template.name}</p><p className="mt-1 text-[10px] text-white/40">{template.fields.length} field{template.fields.length === 1 ? "" : "s"} · {template.fields.map((field) => field.label).join(", ")}</p></div><button type="button" onClick={() => beginTemplate(template)} className="rounded-lg border border-white/10 px-3 py-2 text-[11px] text-white/75 hover:bg-white/10">Edit</button><button type="button" onClick={() => void deleteTemplate(template.id)} disabled={templateSaving} aria-label={"Delete " + template.name} className="rounded-lg p-2 text-white/40 hover:bg-red-500/10 hover:text-red-200 disabled:opacity-40"><Trash2 className="h-4 w-4" /></button></div>)}</div> : <div className="rounded-xl border border-dashed border-white/15 px-5 py-10 text-center"><FileText className="mx-auto h-7 w-7 text-white/30" /><p className="mt-3 text-sm font-medium text-white/80">No templates yet</p><p className="mt-1 text-xs text-white/40">Create a set of profile questions once, then reuse it across graduating sets.</p></div>}
              </> : <>
                <div className="space-y-2"><label className="text-xs font-medium text-white/65">Template name</label><input autoFocus value={templateName} onChange={(event) => setTemplateName(event.target.value)} maxLength={80} placeholder="e.g. Graduating Student Profile" className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-300/50" /></div>
                <div className="space-y-2"><p className="text-xs font-semibold text-white/80">Fields</p>{templateFields.map((field) => <div key={field.id} className="space-y-2 rounded-lg border border-white/10 bg-white/[0.04] p-3"><input value={field.label} onChange={(event) => setTemplateFields((current) => current.map((item) => item.id === field.id ? { ...item, label: event.target.value } : item))} maxLength={80} aria-label="Field label" className="w-full rounded-lg border border-white/10 bg-black/20 px-2.5 py-2 text-xs text-white" /><div className="flex items-center gap-2"><select value={field.type} onChange={(event) => setTemplateFields((current) => current.map((item) => item.id === field.id ? { ...item, type: event.target.value as "short-text" | "long-text" | "date" } : item))} className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#10264a] px-2 py-2 text-[11px] text-white"><option value="short-text">Short answer</option><option value="long-text">Long answer</option><option value="date">Date</option></select><button type="button" onClick={() => setTemplateFields((current) => current.filter((item) => item.id !== field.id))} aria-label={"Remove " + field.label} className="rounded p-1.5 text-white/35 hover:text-red-200"><Trash2 className="h-3.5 w-3.5" /></button></div></div>)}</div>
                <div className="space-y-2 rounded-xl border border-white/10 bg-black/10 p-3"><input value={templateFieldLabel} onChange={(event) => setTemplateFieldLabel(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") addTemplateField(); }} maxLength={80} placeholder="Field name (e.g. Best Moment)" className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 text-xs text-white outline-none placeholder:text-white/30" /><div className="grid grid-cols-2 gap-2"><select value={templateFieldType} onChange={(event) => setTemplateFieldType(event.target.value as "short-text" | "long-text" | "date")} className="rounded-lg border border-white/10 bg-[#10264a] px-2.5 py-2 text-xs text-white"><option value="short-text">Short answer</option><option value="long-text">Long answer</option><option value="date">Date</option></select></div><button type="button" onClick={addTemplateField} disabled={!templateFieldLabel.trim() || templateFields.length >= 30 || templateFields.some((field) => field.label.trim().toLowerCase() === templateFieldLabel.trim().toLowerCase())} className="w-full rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-white/80 hover:bg-white/5 disabled:opacity-40">Add field</button></div>
                <div className="flex justify-end gap-2"><button type="button" onClick={() => setTemplateEditing(false)} className="rounded-lg border border-white/10 px-4 py-2.5 text-xs text-white/65">Cancel</button><button type="button" onClick={() => void saveTemplate()} disabled={!templateName.trim() || !templateFields.length || templateFields.some((field) => !field.label.trim()) || new Set(templateFields.map((field) => field.label.trim().toLowerCase())).size !== templateFields.length || templateSaving} className="rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40">{templateSaving ? "Saving…" : "Save template"}</button></div>
              </>}
            </div>
          </div>
        </div>
      )}
      {featuredAddDialogOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="featured-add-dialog-title">
          <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-white/15 bg-[#0b1d3c] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4"><div><h2 id="featured-add-dialog-title" className="text-base font-semibold text-white">Add featured image</h2></div><button type="button" onClick={() => setFeaturedAddDialogOpen(false)} className="rounded-lg p-2 text-white/50 hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button></div>
            <div className="space-y-2 p-5">
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-4 text-sm text-white/85 hover:bg-white/10"><Image className="h-5 w-5 text-blue-200" /><span className="flex-1">Upload image</span><input type="file" accept="image/*" className="sr-only" onChange={(event) => { handleFeaturedImage(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>
              <button type="button" onClick={() => { setFeaturedAddDialogOpen(false); void openFeaturedMemoryDialog(); }} className="flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-4 text-left text-sm text-white/85 hover:bg-white/10"><Images className="h-5 w-5 text-blue-200" /><span className="flex-1">Select memory</span><ChevronRight className="h-4 w-4 text-white/40" /></button>
            </div>
          </div>
        </div>
      )}
      {imageLightboxUrl && <div className={"fixed inset-0 z-[180] flex items-center justify-center bg-black/95 p-3 backdrop-blur-sm transition-opacity duration-200 ease-out sm:p-6 motion-reduce:transition-none " + (imageLightboxVisible ? "opacity-100" : "opacity-0")} role="dialog" aria-modal="true" aria-label="Full-size image" onClick={closeImageLightbox}>
        <button type="button" onClick={(event) => { event.stopPropagation(); closeImageLightbox(); }} aria-label="Close full-size image" className={"absolute right-4 top-4 z-10 rounded-full bg-white/10 p-2.5 text-white backdrop-blur-sm transition-all duration-150 hover:rotate-90 hover:bg-white/20 motion-reduce:transition-none " + (imageLightboxVisible ? "translate-y-0 scale-100 opacity-100" : "-translate-y-2 scale-90 opacity-0")}><X className="h-5 w-5" /></button>
        <img src={imageLightboxUrl} alt="Full-size preview" onClick={(event) => event.stopPropagation()} className={"max-h-full max-w-full rounded-sm object-contain shadow-[0_18px_80px_rgba(0,0,0,0.45)] transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none " + (imageLightboxVisible ? "scale-100 opacity-100" : "scale-[0.94] opacity-0")} style={{ willChange: "transform, opacity" }} />
      </div>}
      
      {featuredCropFile && <ImageCropDialog isOpen={!!featuredCropFile} onClose={() => setFeaturedCropFile(null)} imageFile={featuredCropFile} onSave={saveFeaturedCrop} aspectRatio={1} minWidth={1200} minHeight={1200} cropLabel="Featured Image" saveButtonText="Use this image" />}
      {graduatingSetCropFile && <ImageCropDialog isOpen={!!graduatingSetCropFile} onClose={() => setGraduatingSetCropFile(null)} imageFile={graduatingSetCropFile} onSave={saveGraduatingSetCrop} aspectRatio={16 / 9} minWidth={1600} minHeight={900} cropLabel="Group Photograph" saveButtonText="Ok" />}
      {studentGraduationCropFile && <ImageCropDialog isOpen={!!studentGraduationCropFile} onClose={() => setStudentGraduationCropFile(null)} imageFile={studentGraduationCropFile} onSave={saveStudentGraduationCrop} aspectRatio={4 / 3} minWidth={1200} minHeight={900} cropLabel="Graduation Photograph" saveButtonText="Ok" />}
      {featuredMemoryDialogOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="featured-memory-dialog-title">
          <div className="max-h-[88dvh] w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-[#0b1d3c] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div><h2 id="featured-memory-dialog-title" className="text-base font-semibold text-white">Select a memory</h2><p className="mt-1 text-xs text-white/45">Search your organization's approved memories.</p></div>
              <button type="button" onClick={() => setFeaturedMemoryDialogOpen(false)} className="rounded-lg p-2 text-white/50 hover:bg-white/10 hover:text-white" aria-label="Close memory selector"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3 p-5">
              <div className="relative"><Images className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" /><input autoFocus value={featuredMemorySearch} onChange={(event) => setFeaturedMemorySearch(event.target.value)} placeholder="Search memories by title, year or category..." className="w-full rounded-lg border border-white/10 bg-black/20 py-3 pl-9 pr-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-blue-300/50" /></div>
              <div className="max-h-[52dvh] space-y-2 overflow-y-auto">
                {featuredMemoryLoading ? <p className="py-8 text-center text-xs text-white/45">Loading your memories...</p>
                  : featuredMemoryError ? <p className="rounded-lg border border-red-300/20 bg-red-500/10 p-3 text-xs text-red-200">{featuredMemoryError}</p>
                  : featuredMemoryResults.filter((memory) => [memory.title, memory.year, memory.category, memory.description].some((value) => String(value || "").toLowerCase().includes(featuredMemorySearch.trim().toLowerCase()))).map((memory) => <button key={memory.id} type="button" onClick={() => addFeaturedMemory(memory)} className="flex w-full items-center gap-3 rounded-xl border border-white/10 bg-black/10 p-3 text-left transition hover:bg-white/5">{memory.imageUrl ? <img src={memory.imageUrl} alt="" className="h-14 w-20 shrink-0 rounded-lg object-cover" /> : <div className="flex h-14 w-20 shrink-0 items-center justify-center rounded-lg bg-white/10"><Images className="h-5 w-5 text-white/40" /></div>}<span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-white">{memory.title}</span><span className="mt-1 block text-[10px] text-white/45">{memory.eventDate ? new Date(memory.eventDate).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : memory.year || "Date not set"}{memory.category ? ` · ${memory.category}` : ""}</span></span></button>)}
                {!featuredMemoryLoading && !featuredMemoryError && featuredMemoryResults.filter((memory) => [memory.title, memory.year, memory.category, memory.description].some((value) => String(value || "").toLowerCase().includes(featuredMemorySearch.trim().toLowerCase()))).length === 0 && <p className="py-8 text-center text-xs text-white/45">{featuredMemorySearch.trim() ? "No memories match your search." : "No approved memories are available yet."}</p>}
              </div>
              <p className="text-[10px] text-white/35">Only approved memories from this organization's memory library are shown.</p>
            </div>
          </div>
        </div>
      )}
      {personCropSource && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="person-crop-title">
          <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-[#0b1d3c] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <h2 id="person-crop-title" className="text-base font-semibold text-white">Crop</h2>
            </div>
            <div className="relative h-[min(62vh,420px)] w-full bg-black/40">
              <Cropper image={personCropSource} crop={personCrop} zoom={personCropZoom} aspect={1} cropShape="round" showGrid={false} onCropChange={setPersonCrop} onZoomChange={setPersonCropZoom} onCropComplete={(_, areaPixels) => setPersonCroppedArea(areaPixels)} />
            </div>
            <div className="space-y-3 p-5">
              <label className="block space-y-2"><span className="text-xs text-white/65">Zoom</span><input type="range" min="1" max="3" step="0.05" value={personCropZoom} onChange={(event) => setPersonCropZoom(Number(event.target.value))} className="w-full accent-blue-500" /></label>
              <div className="flex justify-end gap-2"><button type="button" onClick={() => setPersonCropSource("")} disabled={dialogBusy} className="rounded-lg border border-white/15 px-4 py-2.5 text-xs font-medium text-white/70 hover:bg-white/5">Cancel</button><button type="button" onClick={() => void confirmPersonCrop()} disabled={dialogBusy || !personCroppedArea} className="rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40">{dialogBusy ? "Cropping and uploading..." : "Ok"}</button></div>
            </div>
          </div>
        </div>
      )}
      {contentDialogKind && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="content-dialog-title">
          <div className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/15 bg-[#0b1d3c] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4"><div><h2 id="content-dialog-title" className="text-base font-semibold text-white">{contentDialogKind === "user" ? "Add Person" : contentDialogKind === "image" ? "Use memory" : "Add memory"}</h2></div><button type="button" onClick={() => setContentDialogKind(null)} className="rounded-lg p-2 text-white/50 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button></div>
            <div className="space-y-4 p-5">
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-black/15 p-1"><button type="button" onClick={() => { setContentDialogMode("upload"); setDialogError(""); }} className={`rounded-lg px-3 py-2.5 text-xs font-medium ${contentDialogMode === "upload" ? "bg-white/15 text-white" : "text-white/45 hover:text-white"}`}>Upload new</button><button type="button" onClick={() => { setContentDialogMode("connect"); setDialogError(""); }} className={`rounded-lg px-3 py-2.5 text-xs font-medium ${contentDialogMode === "connect" ? "bg-white/15 text-white" : "text-white/45 hover:text-white"}`}>Connect existing</button></div>
              {contentDialogKind === "user" && contentDialogMode === "upload" ? (
                <div className="space-y-3">
                  <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-white/15 bg-black/10 p-4"><div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border border-white/10 bg-white/5">{personImagePreview ? <img src={personImagePreview} alt="Person preview" className="h-full w-full object-cover" /> : <UserRound className="h-8 w-8 text-white/30" />}</div><label className="cursor-pointer rounded-lg border border-white/15 px-3 py-2 text-xs text-white/75 hover:bg-white/5">Choose photograph<input type="file" accept="image/*" className="sr-only" onChange={(event) => handlePersonImage(event.target.files?.[0])} /></label><p className="text-[10px] text-white/35">Image files up to 10MB</p></div>
                  <label className="block space-y-1.5"><span className="text-xs text-white/60">Full name</span><input value={personName} onChange={(event) => setPersonName(event.target.value)} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-300/50" placeholder="Enter person's name" /></label>
                  <label className="block space-y-1.5"><span className="text-xs text-white/60">Role (optional)</span><input value={personRole} onChange={(event) => setPersonRole(event.target.value)} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-300/50" placeholder="" /></label>
                  <label className="block space-y-1.5"><span className="text-xs text-white/60">Short description (optional)</span><textarea value={personDescription} onChange={(event) => setPersonDescription(event.target.value)} rows={3} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-300/50" placeholder="Add a short introduction" /></label>
                  <button type="button" onClick={saveUploadedPerson} disabled={!personName.trim() || !personImagePreview} className="w-full rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-40">Add</button>
                  
                </div>
              ) : contentDialogKind === "user" ? (
                <div className="space-y-3"><label className="block space-y-1.5"><span className="text-xs text-white/60">Search Yearbuk users</span><input value={userSearch} onChange={(event) => void searchExistingUsers(event.target.value)} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-300/50" placeholder="Search by name or username" /></label><div className="max-h-64 space-y-2 overflow-y-auto">{userResults.map((person) => <button key={person.id} type="button" onClick={() => setChosenUser(person)} className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left ${chosenUser?.id === person.id ? "border-blue-300/50 bg-blue-500/10" : "border-white/10 bg-black/10 hover:bg-white/5"}`}>{person.profileImage ? <img src={person.profileImage} alt="" className="h-10 w-10 rounded-full object-cover" /> : <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10"><UserRound className="h-5 w-5 text-white/50" /></div>}<span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-white">{person.fullName}</span><span className="block text-xs text-white/40">@{person.username}</span></span>{chosenUser?.id === person.id && <Check className="h-4 w-4 text-blue-200" />}</button>)}{userSearch.trim().length >= 2 && userResults.length === 0 && <p className="py-5 text-center text-xs text-white/40">No matching users found.</p>} </div><label className="block space-y-1.5"><span className="text-xs text-white/60">Role (optional)</span><input value={personRole} onChange={(event) => setPersonRole(event.target.value)} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-300/50" placeholder="" /></label><label className="block space-y-1.5"><span className="text-xs text-white/60">Description (optional)</span><textarea value={personDescription} onChange={(event) => setPersonDescription(event.target.value)} rows={3} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-300/50" placeholder="Add a short introduction" /></label><button type="button" onClick={connectExistingUser} disabled={!chosenUser} className="w-full rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-40">Connect selected user</button></div>
               ) : contentDialogMode === "upload" ? (
                <div className="space-y-3">
                  <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-white/15 bg-black/10 p-4"><div className="flex h-32 w-full items-center justify-center overflow-hidden rounded-lg bg-white/5">{memoryImagePreview ? <img src={memoryImagePreview} alt="Memory preview" className="h-full w-full object-cover" /> : <Images className="h-8 w-8 text-white/30" />}</div><label className="cursor-pointer rounded-lg border border-white/15 px-3 py-2 text-xs text-white/75 hover:bg-white/5">Choose memory image<input type="file" accept="image/*" className="sr-only" onChange={(event) => handleMemoryImage(event.target.files?.[0])} /></label></div>
                  <label className="block space-y-1.5"><span className="text-xs text-white/60">Memory title</span><input value={memoryTitle} onChange={(event) => setMemoryTitle(event.target.value)} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-300/50" placeholder="e.g. Graduation Day" /></label>
                  <label className="block space-y-1.5"><span className="text-xs text-white/60">Description (optional)</span><textarea value={memoryDescription} onChange={(event) => setMemoryDescription(event.target.value)} rows={2} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-300/50" /></label>
                  <label className="block space-y-1.5"><span className="text-xs text-white/60">Event date</span><input type="date" value={memoryDate} onChange={(event) => setMemoryDate(event.target.value)} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white" /></label>
                  <label className="block space-y-1.5"><span className="text-xs text-white/60">Category</span><select value={memoryCategory} onChange={(event) => setMemoryCategory(event.target.value)} className="w-full rounded-lg border border-white/10 bg-[#10264a] px-3 py-2.5 text-sm text-white"><option value="graduation">Graduation</option><option value="sports">Sports</option><option value="arts">Arts</option><option value="field_trips">Field trips</option><option value="academic">Academic</option><option value="others">Others</option></select></label>
                  <button type="button" onClick={() => void uploadMemory()} disabled={dialogBusy || !memoryTitle.trim() || !memoryImageFile} className="w-full rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-40">{dialogBusy ? "Uploading memory..." : "Upload memory to organization library"}</button>
                </div>
              ) : (
                <div className="space-y-3"><p className="text-xs text-white/45">Choose an approved memory already in this organization's memory library.</p><div className="max-h-72 space-y-2 overflow-y-auto">{memoryResults.map((memory) => <button key={memory.id} type="button" onClick={() => setChosenMemory(memory)} className={`flex w-full items-center gap-3 rounded-xl border p-2.5 text-left ${chosenMemory?.id === memory.id ? "border-blue-300/50 bg-blue-500/10" : "border-white/10 bg-black/10 hover:bg-white/5"}`}>{memory.imageUrl ? <img src={memory.imageUrl} alt="" className="h-12 w-16 rounded-md object-cover" /> : <div className="flex h-12 w-16 items-center justify-center rounded-md bg-white/10"><Images className="h-5 w-5 text-white/40" /></div>}<span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium text-white">{memory.title}</span><span className="mt-1 block text-[10px] text-white/40">{memory.year} · {memory.category || "Memory"}</span></span>{chosenMemory?.id === memory.id && <Check className="h-4 w-4 text-blue-200" />}</button>)}{!dialogBusy && memoryResults.length === 0 && <p className="py-6 text-center text-xs text-white/40">No approved memories found in this organization's library.</p>}</div><button type="button" onClick={connectExistingMemory} disabled={!chosenMemory} className="w-full rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-40">Connect selected memory</button></div>
              )}
              {dialogError && <p className="rounded-lg border border-red-300/20 bg-red-500/10 p-3 text-xs text-red-200">{dialogError}</p>}
              {dialogBusy && (contentDialogKind === "memory" || contentDialogKind === "image") && contentDialogMode === "connect" && <p className="text-center text-xs text-white/40">Loading organization memories...</p>}
            </div>
          </div>
        </div>
      )}
      {builderError && builderLoaded && <div className="w-full px-3 pb-3 text-xs text-red-200 sm:px-5">{builderError}</div>}
      </>}
    </div>
    </ViewerDashboardLayout>
  );
}