import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, FileText, Plus, Search, ExternalLink, CalendarDays, Loader2, Newspaper, Layers3, Power } from "lucide-react";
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
  publicationYear?: number | null;
  yearbookId?: string | null;
  fileUrl?: string | null;
  fileName?: string | null;
  status: string;
  isActive?: boolean;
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
  const [publicationYear, setPublicationYear] = useState("");
  const [uploadType, setUploadType] = useState<"pdf" | "image">("image");
  const [saving, setSaving] = useState(false);
  const [openingBookId, setOpeningBookId] = useState<string | null>(null);
  const [togglingBookId, setTogglingBookId] = useState<string | null>(null);
  const [pendingDeactivationBook, setPendingDeactivationBook] = useState<BookRecord | null>(null);
  const [showDeactivationConfirm, setShowDeactivationConfirm] = useState(false);
  const [showDeactivationDetails, setShowDeactivationDetails] = useState(false);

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

  const currentYear = CURRENT_YEAR;
  const foundingYear = Number(school?.yearFounded) || currentYear;
  const publicationYears = Array.from(
    { length: Math.max(1, currentYear - Math.min(foundingYear, currentYear) + 1) },
    (_, index) => Math.min(foundingYear, currentYear) + index,
  );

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

    return books
      .map((book, originalIndex) => ({ book, originalIndex }))
      .filter(({ book }) =>
        !term ||
        [book.title, book.category, book.customCategory, book.publicationYear?.toString()]
          .some((value) => String(value || "").toLowerCase().includes(term)),
      )
      .sort((a, b) => {
        const activeDifference = Number(b.book.isActive !== false) - Number(a.book.isActive !== false);
        if (activeDifference) return activeDifference;
        const yearDifference =
          (Number(b.book.publicationYear) || 0) -
          (Number(a.book.publicationYear) || 0);

        // Keep the API's existing order when publications share a year.
        return yearDifference || a.originalIndex - b.originalIndex;
      })
      .map(({ book }) => book);
  }, [books, searchTerm]);

  const resetForm = () => {
    setBookType("yearbook");
    setCategory("magazine");
    setCustomCategory("");
    setTitle("");
    setPublicationYear("");
    setUploadType("image");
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
          publicationYear: publicationYear || null,
          uploadType: bookType === "yearbook" || bookType === "other" ? uploadType : null,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Could not create book");
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", resolvedSchoolId, "books"] });
      resetForm();
      toast({ title: "Book created", description: "Your new book slot is ready." });
      if ((payload.bookType === "yearbook" || payload.bookType === "other") && payload.yearbookId) {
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

  const skipDeactivationDetailsKey = resolvedSchoolId
    ? `yearbuk:skip-deactivation-details:${resolvedSchoolId}`
    : null;

  const requestBookDeactivation = (book: BookRecord) => {
    if (book.isActive === false) {
      void toggleBookActive(book);
      return;
    }
    setPendingDeactivationBook(book);
    setShowDeactivationConfirm(true);
  };

  const continueDeactivation = () => {
    const book = pendingDeactivationBook;
    if (!book) return;
    setShowDeactivationConfirm(false);
    const skipDetails = skipDeactivationDetailsKey
      ? localStorage.getItem(skipDeactivationDetailsKey) === "true"
      : false;
    if (skipDetails) {
      void toggleBookActive(book);
    } else {
      setShowDeactivationDetails(true);
    }
  };

  const confirmDeactivation = (skipFutureDetails = false) => {
    const book = pendingDeactivationBook;
    if (!book) return;
    if (skipFutureDetails && skipDeactivationDetailsKey) {
      localStorage.setItem(skipDeactivationDetailsKey, "true");
    }
    setShowDeactivationDetails(false);
    setPendingDeactivationBook(null);
    void toggleBookActive(book);
  };

  const toggleBookActive = async (book: BookRecord) => {
    if (!resolvedSchoolId || !user?.id || togglingBookId) return;
    const nextIsActive = book.isActive === false;
    setTogglingBookId(book.id);
    try {
      const response = await fetch(`/api/schools/${resolvedSchoolId}/books/${book.id}/activation`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${user.id}`,
          ...(user.authVersion !== undefined ? { "X-Auth-Version": String(user.authVersion) } : {}),
        },
        body: JSON.stringify({ isActive: nextIsActive }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Could not update publication status");
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", resolvedSchoolId, "books"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", resolvedSchoolId, "books", "public"] });
      toast({
        title: nextIsActive ? "Publication reactivated" : "Publication deactivated",
        description: nextIsActive ? "The publication is active again." : "The publication has been moved to the inactive section.",
      });
    } catch (error: any) {
      toast({ title: "Could not update publication", description: error.message, variant: "destructive" });
    } finally {
      setTogglingBookId(null);
    }
  };

  const openBook = async (book: BookRecord) => {
    if (!resolvedSchoolId || !user?.id) return;
    if (book.bookType === "yearbook" && book.yearbookId) {
      setLocation(`/yearbook-manage/${book.publicationYear || book.yearbook?.year}?school=${resolvedSchoolId}&yearbook=${book.yearbookId}`);
      return;
    }
    if (book.bookType === "yearbuk") {
      setLocation(`/yearbook-builder/${resolvedSchoolId}/${book.id}`);
      return;
    }
    if (book.bookType === "other") {
      setOpeningBookId(book.id);
      try {
        const response = await fetch(`/api/schools/${resolvedSchoolId}/books/${book.id}/initialize-pages`, {
          method: "POST",
          credentials: "include",
          headers: {
            Authorization: `Bearer ${user.id}`,
            ...(user.authVersion !== undefined ? { "X-Auth-Version": String(user.authVersion) } : {}),
          },
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || "Could not open publication manager");
        await queryClient.invalidateQueries({ queryKey: ["/api/schools", resolvedSchoolId, "books"] });
        setLocation(`/yearbook-manage/${payload.publicationYear}?school=${resolvedSchoolId}&yearbook=${payload.yearbookId}`);
      } catch (error: any) {
        toast({ title: "Could not open publication", description: error.message, variant: "destructive" });
      } finally {
        setOpeningBookId(null);
      }
    }
  };

  const bookTypeLabel = (type: BookType) =>
    type === "yearbook" ? "Yearbook" : type === "yearbuk" ? "Interactive" : "Other publication";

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
            <Card key={book.id} className={`overflow-hidden rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-lg transition ${book.isActive === false ? "opacity-55" : "hover:bg-white/10"}`}>
              <CardContent className="space-y-4 p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/10">
                    {book.bookType === "yearbook" ? <BookOpen className="h-5 w-5 text-blue-200" /> : book.bookType === "yearbuk" ? <Layers3 className="h-5 w-5 text-blue-200" /> : <Newspaper className="h-5 w-5 text-amber-200" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="break-words font-semibold">{book.title}</h3>
                    <p className="mt-1 text-xs text-blue-200">{book.bookType === "other" ? categoryLabel(book) : bookTypeLabel(book.bookType)}</p>
                    {book.isActive === false && <p className="mt-1 text-xs font-medium text-red-300">Deactivated</p>}
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => requestBookDeactivation(book)}
                    disabled={!!togglingBookId}
                    aria-label={book.isActive === false ? `Reactivate ${book.title}` : `Deactivate ${book.title}`}
                    title={book.isActive === false ? "Reactivate publication" : "Deactivate publication"}
                    data-testid={`button-toggle-book-${book.id}`}
                    className="h-8 w-8 shrink-0 text-red-400 hover:bg-red-500/10 hover:text-red-300"
                  >
                    {togglingBookId === book.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
                  </Button>
                </div>
                <div className={`flex flex-wrap gap-3 text-xs text-blue-200 ${book.isActive === false ? "pointer-events-none select-none opacity-50" : ""}`} aria-disabled={book.isActive === false}>
                  {book.publicationYear && <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" /> {book.publicationYear}</span>}
                  {book.fileName && <span className="inline-flex items-center gap-1"><FileText className="h-3.5 w-3.5" /> {book.fileName}</span>}
                </div>
                <div className={`flex flex-wrap items-center gap-2 border-t border-white/10 pt-3 ${book.isActive === false ? "pointer-events-none select-none opacity-40" : ""}`} aria-disabled={book.isActive === false}>
                  <>
                      <Button size="sm" onClick={() => openBook(book)} disabled={openingBookId === book.id || book.isActive === false} className="bg-blue-600/80 hover:bg-blue-600">
                        {openingBookId === book.id ? <><Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Opening…</> : book.bookType === "yearbuk" ? "Manage Interactive" : book.bookType === "other" ? "Manage Publication" : "Manage Yearbook"}
                      </Button>
                      {book.bookType === "other" && book.fileUrl && <a href={book.isActive === false ? undefined : book.fileUrl} onClick={event => { if (book.isActive === false) event.preventDefault(); }} target="_blank" rel="noreferrer" aria-disabled={book.isActive === false} className={`inline-flex items-center gap-1 text-xs text-blue-200 hover:text-white ${book.isActive === false ? "pointer-events-none opacity-40" : ""}`}>View previous file <ExternalLink className="h-3 w-3" /></a>}
                      {book.bookType === "yearbuk" && book.status === "published" && (
                        <Button size="sm" variant="outline" disabled={book.isActive === false} onClick={() => setLocation(`/yearbuk/${resolvedSchoolId}/${book.id}`)} className="border-white/20 bg-transparent text-white hover:bg-white/5">
                          View live
                        </Button>
                      )}
                  </>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {showDeactivationConfirm && pendingDeactivationBook && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowDeactivationConfirm(false); }}>
          <div className="w-full max-w-md rounded-xl border border-white/15 bg-[#0b1d3a] p-5 text-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="deactivate-step-one-title">
            <h3 id="deactivate-step-one-title" className="text-base font-semibold">Deactivate this publication?</h3>
            <p className="mt-2 text-sm leading-6 text-white/65">You’re about to deactivate <span className="font-medium text-white">{pendingDeactivationBook.title}</span>. You’ll have a chance to review exactly what this means before it is deactivated.</p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setShowDeactivationConfirm(false)} className="border-white/15 bg-transparent text-white hover:bg-white/5">Cancel</Button>
              <Button type="button" onClick={continueDeactivation} className="bg-blue-600 text-white hover:bg-blue-700">Continue</Button>
            </div>
          </div>
        </div>
      )}

      {showDeactivationDetails && pendingDeactivationBook && (
        <div className="fixed inset-0 z-[71] flex items-center justify-center bg-black/70 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowDeactivationDetails(false); }}>
          <div className="w-full max-w-lg rounded-xl border border-white/15 bg-[#0b1d3a] text-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="deactivate-details-title">
            <div className="border-b border-white/10 px-5 py-4 sm:px-6">
              <h3 id="deactivate-details-title" className="text-base font-semibold">Before you deactivate this Yearbook</h3>
              <p className="mt-2 text-sm leading-6 text-white/60">Here’s what will happen to <span className="font-medium text-white">{pendingDeactivationBook.title}</span>.</p>
            </div>
            <div className="space-y-3 px-5 py-5 sm:px-6">
              <div className="flex gap-3"><span className="mt-0.5 text-red-300">•</span><p className="text-sm leading-6 text-white/75">It will be removed from the public organization profile and will no longer be presented as an active publication.</p></div>
              <div className="flex gap-3"><span className="mt-0.5 text-red-300">•</span><p className="text-sm leading-6 text-white/75">New purchases will be disabled while it is deactivated.</p></div>
              <div className="flex gap-3"><span className="mt-0.5 text-emerald-300">•</span><p className="text-sm leading-6 text-white/75">People who already purchased it will keep their access.</p></div>
              <div className="flex gap-3"><span className="mt-0.5 text-emerald-300">•</span><p className="text-sm leading-6 text-white/75">Nothing will be permanently deleted. The Yearbook and its content will remain saved, and you can reactivate it later.</p></div>
            </div>
            <div className="flex flex-col gap-2 border-t border-white/10 px-5 py-4 sm:px-6">
              <Button type="button" onClick={() => confirmDeactivation()} disabled={!!togglingBookId} className="w-full bg-red-600 text-white hover:bg-red-700">Deactivate Yearbook</Button>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
                <Button type="button" variant="ghost" onClick={() => confirmDeactivation(true)} disabled={!!togglingBookId} className="justify-start text-white/65 hover:bg-white/5 hover:text-white">Don’t show this explanation again</Button>
                <Button type="button" variant="outline" onClick={() => setShowDeactivationDetails(false)} disabled={!!togglingBookId} className="border-white/15 bg-transparent text-white hover:bg-white/5">Go back</Button>
              </div>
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


            {(bookType === "yearbook" || bookType === "other") && (
              <div className="space-y-2">
                <label className="text-sm font-medium text-white">Upload type</label>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" aria-pressed={uploadType === "pdf"} onClick={() => setUploadType("pdf")} className={`rounded-lg border p-3 text-left transition-colors ${uploadType === "pdf" ? "border-blue-400 bg-blue-500/10" : "border-white/15 bg-transparent hover:bg-white/5"}`}>
                    <FileText className="mb-1 h-5 w-5 text-blue-200" />
                    <span className="block text-sm font-semibold text-white">PDF</span>
                    <span className="mt-1 block text-xs text-white/60">Upload a complete publication as one PDF.</span>
                  </button>
                  <button type="button" aria-pressed={uploadType === "image"} onClick={() => setUploadType("image")} className={`rounded-lg border p-3 text-left transition-colors ${uploadType === "image" ? "border-blue-400 bg-blue-500/10" : "border-white/15 bg-transparent hover:bg-white/5"}`}>
                    <Layers3 className="mb-1 h-5 w-5 text-blue-200" />
                    <span className="block text-sm font-semibold text-white">Images</span>
                    <span className="mt-1 block text-xs text-white/60">Upload individual page images.</span>
                  </button>
                </div>
                <p className="text-xs leading-relaxed text-white/55">You can change this later in the publication settings.</p>
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="book-title" className="text-sm font-medium text-white">Book title</label>
              <Input id="book-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder={bookType === "yearbook" ? "e.g. Class of 2027 Yearbook" : bookType === "yearbuk" ? "e.g. Class of 2027 Yearbuk" : "e.g. The School Magazine — Volume 1"} maxLength={180} required className="border-white/20 bg-white/10 text-white placeholder:text-white/45" />
            </div>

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
            </div>

            <div className="flex justify-end gap-2 border-t border-white/10 pt-3 sm:pt-4">
              <Button type="button" variant="outline" onClick={resetForm} disabled={saving}>Cancel</Button>
              <Button type="submit" disabled={saving || !title.trim() || !publicationYear || (bookType === "other" && category === "custom" && !customCategory.trim())} className="bg-blue-600 hover:bg-blue-700">
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Create Book
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
