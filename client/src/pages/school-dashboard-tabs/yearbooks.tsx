import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, FileText, Plus, Search, UploadCloud, ExternalLink, CalendarDays, Loader2, Newspaper, Trash2, AlertTriangle, Layers3, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import type { User, School } from "@shared/schema";
import { CURRENT_YEAR } from "@shared/constants";

type BookType = "yearbook" | "yearbuk" | "other";
type BookRecord = {
  id: string;
  bookType: BookType;
  category?: string | null;
  customCategory?: string | null;
  title: string;
  description?: string | null;
  publicationYear?: number | null;
  educationLevel?: string | null;
  yearbookId?: string | null;
  fileUrl?: string | null;
  fileName?: string | null;
  status: string;
  yearbook?: { id: string; year: number; isPublished?: boolean; pageCount?: number } | null;
};

const OTHER_CATEGORIES = [
  { value: "magazine", label: "Magazine" },
  { value: "newsletter", label: "Newsletter" },
  { value: "journal", label: "Journal" },
  { value: "anniversary", label: "Anniversary book" },
  { value: "event", label: "Event publication" },
  { value: "special_edition", label: "Special edition" },
  { value: "custom", label: "Custom category" },
];

const categoryLabel = (book: BookRecord) =>
  book.category === "custom"
    ? book.customCategory || "Custom publication"
    : OTHER_CATEGORIES.find((category) => category.value === book.category)?.label || "Publication";

export default function SchoolBooks({ schoolId: activeSchoolId }: { schoolId?: string }) {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [user, setUser] = useState<User | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [bookType, setBookType] = useState<BookType>("yearbook");
  const [category, setCategory] = useState("magazine");
  const [customCategory, setCustomCategory] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [publicationYear, setPublicationYear] = useState("");
  const [educationLevel, setEducationLevel] = useState<"primary" | "secondary">("secondary");
  const [saving, setSaving] = useState(false);
  const [uploadingBookId, setUploadingBookId] = useState<string | null>(null);
  const [bookPendingDeletion, setBookPendingDeletion] = useState<BookRecord | null>(null);
  const [deletingBookId, setDeletingBookId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const stored = localStorage.getItem("user");
      if (stored) setUser(JSON.parse(stored));
    } catch {
      setUser(null);
    }
  }, []);

  const resolvedSchoolId = activeSchoolId || user?.schoolId || user?.id;
  const { data: school } = useQuery<School>({
    queryKey: ["/api/schools", resolvedSchoolId],
    enabled: !!resolvedSchoolId,
    queryFn: async () => {
      const response = await fetch(`/api/schools/${resolvedSchoolId}`);
      if (!response.ok) throw new Error("Could not load organization");
      return response.json();
    },
  });

  const enabledEducationLevels: Array<"primary" | "secondary"> =
    Array.isArray(school?.educationLevels) && school.educationLevels.length
      ? school.educationLevels
      : ["secondary"];

  const currentYear = CURRENT_YEAR;
  const foundingYear = Number(school?.yearFounded) || currentYear;
  const publicationYears = Array.from(
    { length: Math.max(1, currentYear - Math.min(foundingYear, currentYear) + 1) },
    (_, index) => Math.min(foundingYear, currentYear) + index,
  );

  useEffect(() => {
    if (!enabledEducationLevels.includes(educationLevel)) {
      setEducationLevel(enabledEducationLevels[0] || "secondary");
    }
  }, [school?.id, school?.educationLevels?.join(","), educationLevel]);

  const { data: books = [], isLoading, isError } = useQuery<BookRecord[]>({
    queryKey: ["/api/schools", resolvedSchoolId, "books"],
    enabled: !!resolvedSchoolId && !!user?.id,
    queryFn: async () => {
      const headers: Record<string, string> = { Authorization: `Bearer ${user?.id}` };
      if (user?.authVersion !== undefined) headers["X-Auth-Version"] = String(user.authVersion);
      const response = await fetch(`/api/schools/${resolvedSchoolId}/books`, {
        credentials: "include",
        headers,
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.message || `Could not load Books (HTTP ${response.status})`);
      }
      return response.json();
    },
  });

  const filteredBooks = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return books;
    return books.filter((book) =>
      [book.title, book.description, book.category, book.customCategory, book.publicationYear?.toString()]
        .some((value) => String(value || "").toLowerCase().includes(term)),
    );
  }, [books, searchTerm]);

  const resetForm = () => {
    setBookType("yearbook");
    setCategory("magazine");
    setCustomCategory("");
    setTitle("");
    setDescription("");
    setPublicationYear("");
    setShowCreate(false);
  };

  const createBook = async (event: FormEvent) => {
    event.preventDefault();
    if (!resolvedSchoolId || !user?.id) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/schools/${resolvedSchoolId}/books`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${user.id}`,
          ...(user.authVersion !== undefined ? { "X-Auth-Version": String(user.authVersion) } : {}),
        },
        body: JSON.stringify({
          bookType,
          category: bookType === "other" ? category : null,
          customCategory: bookType === "other" && category === "custom" ? customCategory : null,
          title,
          description,
          publicationYear: publicationYear || null,
          educationLevel,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Could not create book");
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", resolvedSchoolId, "books"] });
      resetForm();
      toast({ title: "Book created", description: "Your new book slot is ready." });
      if (payload.bookType === "yearbook" && payload.yearbookId) {
        setLocation(`/yearbook-manage/${publicationYear}?school=${resolvedSchoolId}&yearbook=${payload.yearbookId}`);
      } else if (payload.bookType === "yearbuk" && payload.id) {
        setLocation(`/yearbook-builder/${resolvedSchoolId}/${payload.id}`);
      }
    } catch (error: any) {
      toast({ title: "Could not create book", description: error.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const uploadPublication = async (bookId: string, file?: File) => {
    if (!file || !resolvedSchoolId || !user?.id) return;
    setUploadingBookId(bookId);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch(`/api/schools/${resolvedSchoolId}/books/${bookId}/upload`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${user.id}`,
          ...(user.authVersion !== undefined ? { "X-Auth-Version": String(user.authVersion) } : {}),
        },
        body: formData,
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Upload failed");
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", resolvedSchoolId, "books"] });
      toast({ title: "Publication uploaded", description: "The file is now attached to this book." });
    } catch (error: any) {
      toast({ title: "Upload failed", description: error.message, variant: "destructive" });
    } finally {
      setUploadingBookId(null);
    }
  };

  const deleteBook = async () => {
    if (!bookPendingDeletion || !resolvedSchoolId || !user?.id) return;
    const book = bookPendingDeletion;
    setDeletingBookId(book.id);
    try {
      const response = await fetch(`/api/schools/${resolvedSchoolId}/books/${book.id}`, {
        method: "DELETE",
        credentials: "include",
        headers: {
          Authorization: `Bearer ${user.id}`,
          ...(user.authVersion !== undefined ? { "X-Auth-Version": String(user.authVersion) } : {}),
        },
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Could not delete this publication");
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", resolvedSchoolId, "books"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/yearbooks", resolvedSchoolId, "all"] });
      setBookPendingDeletion(null);
      toast({ title: "Publication deleted", description: "The publication and its stored assets have been permanently removed." });
    } catch (error: any) {
      toast({ title: "Deletion failed", description: error.message, variant: "destructive" });
    } finally {
      setDeletingBookId(null);
    }
  };

  const openBook = (book: BookRecord) => {
    if (book.bookType === "yearbook" && book.yearbookId) {
      setLocation(`/yearbook-manage/${book.publicationYear || book.yearbook?.year}?school=${resolvedSchoolId}&yearbook=${book.yearbookId}`);
    } else if (book.bookType === "yearbuk") {
      setLocation(`/yearbook-builder/${resolvedSchoolId}/${book.id}`);
    }
  };

  const bookTypeLabel = (type: BookType) =>
    type === "yearbook" ? "Yearbook" : type === "yearbuk" ? "Interactive yearbook" : "Other publication";

  return (
    <div className="flex min-h-[calc(100dvh-14rem)] flex-col space-y-6 lg:min-h-[calc(100dvh-11rem)]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">Books</h2>
          <p className="mt-1 text-sm text-blue-200">Create and manage your organization's yearbooks and other publications.</p>
        </div>
        <Button onClick={() => setShowCreate(true)} className="bg-blue-600 hover:bg-blue-700 text-white" data-testid="button-create-book">
          <Plus className="mr-2 h-4 w-4" /> Create Book
        </Button>
      </div>

      <div className="relative max-w-lg">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/50" />
        <Input
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          placeholder="Search books by title, category or year"
          className="rounded-md border border-white/15 bg-slate-950/40 px-3 py-2 pl-10 text-white placeholder:text-white/45 shadow-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-0"
          data-testid="input-search-books"
        />
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16 text-white/80">
          <Loader2 className="mr-3 h-5 w-5 animate-spin" /> Loading Books...
        </div>
      ) : isError ? (
        <Card className="border-white/20 bg-white/10"><CardContent className="p-6 text-center text-white">Could not load Books. Please refresh and try again.</CardContent></Card>
      ) : filteredBooks.length === 0 ? (
        <Card className="flex min-h-[420px] flex-1 flex-col border-dashed border-white/25 bg-transparent backdrop-blur-none">
          <CardContent className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
            <BookOpen className="mb-4 h-10 w-10 text-blue-200" />
            <h3 className="text-lg font-semibold text-white">{books.length ? "No matching books" : "Your Collection starts here"}</h3>
            <p className="mt-2 max-w-md text-sm text-blue-200">
              {books.length ? "Try a different search." : "Create a traditional Yearbook, an interactive Yearbuk, or another publication such as a magazine or newsletter."}
            </p>
            {!books.length && <Button onClick={() => setShowCreate(true)} className="mt-5 bg-blue-600 hover:bg-blue-700"><Plus className="mr-2 h-4 w-4" /> Create your first book</Button>}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filteredBooks.map((book) => (
            <Card key={book.id} className="overflow-hidden rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-lg transition hover:bg-white/10">
              <CardContent className="space-y-4 p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/10">
                    {book.bookType === "yearbook" ? <BookOpen className="h-5 w-5 text-blue-200" /> : book.bookType === "yearbuk" ? <Layers3 className="h-5 w-5 text-blue-200" /> : <Newspaper className="h-5 w-5 text-amber-200" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="break-words font-semibold">{book.title}</h3>
                    <p className="mt-1 text-xs text-blue-200">{book.bookType === "other" ? categoryLabel(book) : bookTypeLabel(book.bookType)}</p>
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => setBookPendingDeletion(book)}
                    disabled={!!deletingBookId}
                    aria-label={`Delete ${book.title}`}
                    data-testid={`button-delete-book-${book.id}`}
                    className="h-8 w-8 shrink-0 text-red-400 hover:bg-red-500/10 hover:text-red-300"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
                {book.description && <p className="line-clamp-2 text-sm text-white/70">{book.description}</p>}
                <div className="flex flex-wrap gap-3 text-xs text-blue-200">
                  {book.publicationYear && <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" /> {book.publicationYear}</span>}
                  {book.educationLevel && book.bookType !== "other" && <span className="capitalize">{book.educationLevel}</span>}
                  {book.fileName && <span className="inline-flex items-center gap-1"><FileText className="h-3.5 w-3.5" /> {book.fileName}</span>}
                </div>
                <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                  {book.bookType !== "other" ? (
                    <>
                      <Button size="sm" onClick={() => openBook(book)} className="bg-blue-600/80 hover:bg-blue-600">
                        {book.bookType === "yearbuk" ? "Manage Interactive" : "Manage Yearbook"}
                      </Button>
                      {book.bookType === "yearbuk" && book.status === "published" && (
                        <Button size="sm" variant="outline" onClick={() => setLocation(`/yearbuk/${resolvedSchoolId}/${book.id}`)} className="border-white/20 bg-transparent text-white hover:bg-white/5">
                          View live
                        </Button>
                      )}
                    </>
                  ) : (
                    <>
                      <label className="inline-flex cursor-pointer items-center rounded-md bg-blue-600/80 px-3 py-2 text-xs font-medium hover:bg-blue-600">
                        {uploadingBookId === book.id ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <UploadCloud className="mr-2 h-3.5 w-3.5" />}
                        {book.fileUrl ? "Replace file" : "Upload publication"}
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,.webp"
                          className="hidden"
                          disabled={uploadingBookId === book.id}
                          onChange={(event) => uploadPublication(book.id, event.target.files?.[0])}
                        />
                      </label>
                      {book.fileUrl && <a href={book.fileUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-blue-200 hover:text-white">View file <ExternalLink className="h-3 w-3" /></a>}
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {bookPendingDeletion && (
        <div
          className="create-book-dialog-overlay fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget && !deletingBookId) setBookPendingDeletion(null); }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-yearbook-title"
            aria-describedby="delete-yearbook-description"
            className="create-book-dialog-content w-full max-w-md space-y-4 rounded-xl border border-white/10 bg-slate-900 p-5 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-500/15 text-red-300">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 id="delete-yearbook-title" className="text-lg font-semibold text-white">Confirm permanent deletion?</h3>
                <p className="mt-1 text-sm text-white/75">{bookPendingDeletion.title}</p>
              </div>
            </div>
            <p id="delete-yearbook-description" className="text-sm leading-relaxed text-white/70">
              This will permanently delete this publication and its associated content and stored files. This action cannot be undone.
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setBookPendingDeletion(null)} disabled={!!deletingBookId} className="border-white/20 bg-white/5 text-white hover:bg-white/10">
                Cancel
              </Button>
              <Button type="button" variant="destructive" onClick={deleteBook} disabled={!!deletingBookId}>
                {deletingBookId ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Deleting…</> : <><Trash2 className="mr-2 h-4 w-4" /> Permanently delete</>}
              </Button>
            </div>
          </div>
        </div>
      )}

      {showCreate && (
        <div className="create-book-dialog-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-2 sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) resetForm(); }}>
          <form onSubmit={createBook} className="create-book-dialog-content my-3 w-full max-w-lg max-h-[calc(100dvh-1.5rem)] overflow-y-auto space-y-3 sm:my-8 sm:max-h-[calc(100dvh-4rem)] sm:space-y-5 rounded-xl border border-white/20 bg-slate-900 p-3 shadow-2xl sm:p-6" role="dialog" aria-modal="true" aria-labelledby="create-book-title">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="create-book-title" className="text-lg font-semibold text-white sm:text-xl">Create a Book</h3>
                <p className="mt-1 text-xs leading-relaxed text-blue-200 sm:text-sm">Each book is its own publication slot. You can create multiple books for the same year.</p>
              </div>
              <button type="button" onClick={resetForm} disabled={saving} className="rounded-md p-1 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Close"><span aria-hidden="true">×</span></button>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              {([
                { value: "yearbook", label: "Yearbook", note: "Traditional page-based", icon: BookOpen },
                { value: "yearbuk", label: "Interactives", note: "Interactive yearbook", icon: Layers3 },
                { value: "other", label: "Others", note: "Magazines and more", icon: Newspaper },
              ] as const).map((item) => {
                const Icon = item.icon;
                return <button key={item.value} type="button" aria-pressed={bookType === item.value} onClick={() => setBookType(item.value)} className={`rounded-lg border p-2.5 sm:p-3 text-left transition-[transform,border-color,background-color] duration-150 ease-out active:scale-[0.98] motion-reduce:transform-none motion-reduce:transition-none backdrop-blur-none ${bookType === item.value ? "-translate-y-0.5 border-blue-400 bg-transparent" : "border-white/15 bg-transparent hover:bg-transparent"}`}>
                  <Icon className={`mb-1.5 h-4 w-4 text-blue-200 transition-transform duration-150 sm:mb-2 sm:h-5 sm:w-5 motion-reduce:transition-none ${bookType === item.value ? "scale-110" : "scale-100"}`} />
                  <span className="block text-xs font-semibold text-white sm:text-sm">{item.label}</span>
                  <span className="mt-0.5 block text-[10px] leading-tight text-white/60 sm:mt-1 sm:text-[11px]">{item.note}</span>
                </button>;
              })}
            </div>

            {bookType === "other" && (
              <div className="space-y-2">
                <label className="text-sm font-medium text-white" htmlFor="book-category">Publication category</label>
                <select id="book-category" value={category} onChange={(event) => setCategory(event.target.value)} className="h-10 w-full rounded-md border border-white/20 bg-slate-800 px-3 text-sm text-white">
                  {OTHER_CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
                {category === "custom" && <Input value={customCategory} onChange={(event) => setCustomCategory(event.target.value)} placeholder="Enter your category" className="border-white/20 bg-white/10 text-white" required />}
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="book-title" className="text-sm font-medium text-white">Book title</label>
              <Input id="book-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder={bookType === "yearbook" ? "e.g. Class of 2027 Yearbook" : bookType === "yearbuk" ? "e.g. Class of 2027 Yearbuk" : "e.g. The School Magazine — Volume 1"} maxLength={180} required className="border-white/20 bg-white/10 text-white placeholder:text-white/45" />
            </div>

            <div className="space-y-2">
              <label htmlFor="book-description" className="text-sm font-medium text-white">Description <span className="font-normal text-white/50">(optional)</span></label>
              <textarea id="book-description" value={description} onChange={(event) => setDescription(event.target.value)} rows={2} placeholder="What is this publication about?" className="w-full rounded-md border border-white/20 bg-transparent px-3 py-2 text-sm text-white placeholder:text-white/45" />
            </div>

            {bookType !== "other" && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <label htmlFor="book-year" className="text-sm font-medium text-white">Publication year</label>
                  <select
                    id="book-year"
                    value={publicationYear}
                    onChange={(event) => setPublicationYear(event.target.value)}
                    required
                    className="h-10 w-full rounded-md border border-white/20 bg-transparent px-3 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                  >
                    <option value="" disabled>Select publication year</option>
                    {publicationYears.map((year) => (
                      <option key={year} value={String(year)}>{year}</option>
                    ))}
                  </select>
                </div>
                {enabledEducationLevels.length > 1 && <div className="space-y-2">
                  <label htmlFor="book-level" className="text-sm font-medium text-white">Education level</label>
                  <select id="book-level" value={educationLevel} onChange={(event) => setEducationLevel(event.target.value as "primary" | "secondary")} className="h-10 w-full rounded-md border border-white/20 bg-slate-800 px-3 text-sm text-white">
                    {enabledEducationLevels.map((level) => <option key={level} value={level}>{level === "primary" ? "Primary" : "Secondary"}</option>)}
                  </select>
                </div>}
              </div>
            )}

            {bookType === "other" && (
              <div className="space-y-2">
                <label htmlFor="other-book-year" className="text-sm font-medium text-white">Publication year <span className="font-normal text-white/50">(optional)</span></label>
                <select
                  id="other-book-year"
                  value={publicationYear}
                  onChange={(event) => setPublicationYear(event.target.value)}
                  className="h-10 w-full rounded-md border border-white/20 bg-transparent px-3 text-sm text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                >
                  <option value="">Select publication year (optional)</option>
                  {publicationYears.map((year) => (
                    <option key={year} value={String(year)}>{year}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-white/10 pt-3 sm:pt-4">
              <Button type="button" variant="outline" onClick={resetForm} disabled={saving}>Cancel</Button>
              <Button type="submit" disabled={saving || !title.trim() || (bookType === "other" && category === "custom" && !customCategory.trim())} className="bg-blue-600 hover:bg-blue-700">
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Create Book
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
