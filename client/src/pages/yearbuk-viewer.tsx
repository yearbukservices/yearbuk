import { useEffect, useState } from "react";
import { useRoute } from "wouter";
import { ChevronLeft, ChevronRight, GraduationCap, Images, Layers3, UserRound, Moon, Sun } from "lucide-react";

type ContentNode = {
  id: string;
  name: string;
  kind: "folder" | "user" | "memory" | "text";
  children?: ContentNode[];
  description?: string;
  imageUrl?: string | null;
  subtitle?: string;
};

type FeaturedSlide = { id: string; imageUrl: string; title?: string };
type BuilderDocument = {
  content?: ContentNode[];
  featuredSlides?: FeaturedSlide[];
  featuredTitle?: string;
  featuredTitleFont?: string;
  featuredTitleColor?: string;
  featuredDescription?: string;
};

function NodeIcon({ kind }: { kind: ContentNode["kind"] }) {
  if (kind === "folder") return <GraduationCap className="h-5 w-5" />;
  if (kind === "user") return <UserRound className="h-5 w-5" />;
  if (kind === "memory") return <Images className="h-5 w-5" />;
  return <Layers3 className="h-5 w-5" />;
}

export default function YearbukViewer() {
  const [, params] = useRoute("/yearbuk/:schoolId/:bookId");
  const schoolId = params?.schoolId || "";
  const bookId = params?.bookId || "";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [book, setBook] = useState<any>(null);
  const [organization, setOrganization] = useState<any>(null);
  const [document, setDocument] = useState<BuilderDocument>({});
  const [activeSlide, setActiveSlide] = useState(0);
  const [selectedNode, setSelectedNode] = useState<ContentNode | null>(null);
  const [folderTrail, setFolderTrail] = useState<ContentNode[]>([]);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const savedTheme = localStorage.getItem("yearbuk-theme-preference");
      if (savedTheme === "dark") return true;
      if (savedTheme === "light") return false;
    } catch {}
    return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncSystemTheme = (event: MediaQueryListEvent) => {
      try {
        if (localStorage.getItem("yearbuk-theme-preference") === null) setDarkMode(event.matches);
      } catch { setDarkMode(event.matches); }
    };
    media.addEventListener("change", syncSystemTheme);
    return () => media.removeEventListener("change", syncSystemTheme);
  }, []);
  const toggleTheme = () => {
    setDarkMode((current) => {
      const next = !current;
      try { localStorage.setItem("yearbuk-theme-preference", next ? "dark" : "light"); } catch {}
      return next;
    });
  };

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/schools/${encodeURIComponent(schoolId)}/books/${encodeURIComponent(bookId)}/public`, { cache: "no-store" });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.message || "This Yearbuk is not available.");
        if (!cancelled) {
          setBook(payload.book);
          setOrganization(payload.organization);
          setDocument(payload.builderContent || {});
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load this Yearbuk.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    if (schoolId && bookId) void load();
    return () => { cancelled = true; };
  }, [schoolId, bookId]);

  const slides = Array.isArray(document.featuredSlides) ? document.featuredSlides : [];
  useEffect(() => {
    if (slides.length < 2) { setActiveSlide(0); return; }
    const timer = window.setInterval(() => setActiveSlide((index) => (index + 1) % slides.length), 6000);
    return () => window.clearInterval(timer);
  }, [slides.length]);

  const visibleNodes = folderTrail.length
    ? (folderTrail[folderTrail.length - 1].children || [])
    : (Array.isArray(document.content) ? document.content : []);
  const openNode = (node: ContentNode) => {
    if (node.kind === "folder") {
      setFolderTrail((trail) => [...trail, node]);
      setSelectedNode(null);
    } else {
      setSelectedNode(node);
    }
  };
  const goBack = () => {
    if (selectedNode) setSelectedNode(null);
    else if (folderTrail.length) setFolderTrail((trail) => trail.slice(0, -1));
  };

  if (loading) return <div className="flex min-h-screen items-center justify-center bg-[#07152f] text-white/70">Loading Yearbuk…</div>;
  if (error || !book) return <div className="flex min-h-screen items-center justify-center bg-[#07152f] p-6 text-center text-white"><div><h1 className="text-xl font-semibold">Yearbuk unavailable</h1><p className="mt-2 text-sm text-white/60">{error || "This Yearbuk could not be found."}</p></div></div>;

  return (
    <div className={darkMode ? "yearbuk-public-dark min-h-screen bg-[#0b1220] text-slate-100" : "min-h-screen bg-[#f5f7fb] text-slate-900"}>
      <style>{`.yearbuk-public-dark { color-scheme: dark; background: #0b1220 !important; color: #e2e8f0 !important; }
        .yearbuk-public-dark .bg-white { background-color: #172338 !important; }
        .yearbuk-public-dark .bg-\\[\\#f5f7fb\\] { background-color: #0b1220 !important; }
        .yearbuk-public-dark .text-slate-900, .yearbuk-public-dark .text-slate-800, .yearbuk-public-dark .text-slate-700 { color: #e2e8f0 !important; }
        .yearbuk-public-dark .text-slate-600, .yearbuk-public-dark .text-slate-500, .yearbuk-public-dark .text-slate-400 { color: #a8b5c8 !important; }
        .yearbuk-public-dark .border-slate-200, .yearbuk-public-dark .border-slate-300 { border-color: #334155 !important; }
        .yearbuk-public-dark .bg-blue-50 { background-color: #1e3a5f !important; }
        .yearbuk-public-dark .text-blue-700 { color: #93c5fd !important; }
        .yearbuk-public-dark .hover\\:text-slate-900:hover { color: #fff !important; }
        .yearbuk-public-dark .hover\\:border-blue-300:hover { border-color: #60a5fa !important; }
      `}</style>
      <header className={"border-b px-4 py-3 shadow-sm sm:px-8 " + (darkMode ? "border-slate-700 bg-[#172338]" : "border-slate-200 bg-white")}>
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          {organization?.logo ? <img src={organization.logo} alt="" className="h-10 w-10 rounded-lg object-cover" /> : <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0b2450] font-bold text-white">{(organization?.name || "Y").charAt(0)}</div>}
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{organization?.name || "Yearbuk"}</p><p className="text-xs text-slate-500">Interactive Yearbuk</p></div>
          <button type="button" onClick={toggleTheme} aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"} title={darkMode ? "Switch to light mode" : "Switch to dark mode"} className={"inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition " + (darkMode ? "border-slate-600 bg-slate-800 text-amber-300 hover:bg-slate-700" : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100")}>{darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-8 sm:py-10">
        {!selectedNode ? (
          <>
            {folderTrail.length > 0 && <div className="flex items-center gap-2 text-sm text-slate-500"><button onClick={goBack} className="inline-flex items-center gap-1 hover:text-slate-900"><ChevronLeft className="h-4 w-4" /> Back</button><span>/</span>{folderTrail.map((folder, index) => <button key={folder.id} onClick={() => setFolderTrail((trail) => trail.slice(0, index + 1))} className="truncate hover:text-slate-900">{folder.name}</button>)}</div>}
            {folderTrail.length === 0 && (
              <section className="relative isolate flex min-h-[320px] items-end overflow-hidden rounded-2xl bg-[#102b50] p-7 text-white sm:min-h-[440px] sm:p-12">
                {slides.map((slide, index) => <img key={slide.id} src={slide.imageUrl} alt="" className={`absolute inset-0 -z-10 h-full w-full object-cover transition-opacity duration-1000 ${index === activeSlide ? "opacity-100" : "opacity-0"}`} />)}
                <div className="absolute inset-0 -z-10 bg-gradient-to-t from-[#06152e]/95 via-[#102c52]/25 to-transparent" />
                <div className="max-w-3xl">
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/75">Digital yearbook</p>
                  <h1 className="mt-3 text-3xl font-bold sm:text-5xl" style={{ fontFamily: document.featuredTitleFont || "Georgia, serif", color: document.featuredTitleColor || "#ffffff" }}>{document.featuredTitle || book.title}</h1>
                  {document.featuredDescription && <p className="mt-4 max-w-2xl text-sm leading-relaxed text-white/90 sm:text-base">{document.featuredDescription}</p>}
                </div>
                {slides.length > 1 && <div className="absolute bottom-4 right-4 flex items-center gap-2"><button aria-label="Previous image" onClick={() => setActiveSlide((activeSlide - 1 + slides.length) % slides.length)} className="rounded-full bg-black/40 p-2 text-white"><ChevronLeft className="h-4 w-4" /></button><span className="text-xs text-white">{activeSlide + 1} / {slides.length}</span><button aria-label="Next image" onClick={() => setActiveSlide((activeSlide + 1) % slides.length)} className="rounded-full bg-black/40 p-2 text-white"><ChevronRight className="h-4 w-4" /></button></div>}
              </section>
            )}
            {folderTrail.length === 0 && <div><h2 className="text-xl font-bold">{book.title}</h2>{book.description && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">{book.description}</p>}</div>}
            <section>
              <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold">{folderTrail.length ? folderTrail[folderTrail.length - 1].name : "Explore"}</h2><span className="text-xs text-slate-500">{visibleNodes.length} {visibleNodes.length === 1 ? "item" : "items"}</span></div>
              {visibleNodes.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{visibleNodes.map((node) => <button key={node.id} onClick={() => openNode(node)} className="group flex min-h-28 items-center gap-4 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md"><div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-blue-50 text-blue-700">{node.imageUrl ? <img src={node.imageUrl} alt="" className="h-full w-full object-cover" /> : <NodeIcon kind={node.kind} />}</div><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{node.name}</span><span className="mt-1 block text-xs capitalize text-slate-500">{node.kind === "folder" ? `${node.children?.length || 0} items · Open` : node.kind}</span></span><ChevronRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-1" /></button>)}</div> : <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">This Yearbuk does not have any content in this section yet.</div>}
            </section>
          </>
        ) : (
          <section className="mx-auto max-w-3xl">
            <button onClick={goBack} className="mb-5 inline-flex items-center gap-1 text-sm font-medium text-blue-700 hover:underline"><ChevronLeft className="h-4 w-4" /> Back to {folderTrail[folderTrail.length - 1]?.name || "Yearbuk"}</button>
            <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              {selectedNode.imageUrl && <img src={selectedNode.imageUrl} alt={selectedNode.name} className={`w-full object-cover ${selectedNode.kind === "user" ? "mx-auto max-h-[420px] max-w-sm rounded-full p-8" : "max-h-[480px]"}`} />}
              <div className="p-7 text-center sm:p-10"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-700"><NodeIcon kind={selectedNode.kind} /></div><h1 className="mt-4 text-2xl font-bold">{selectedNode.name}</h1>{selectedNode.subtitle && <p className="mt-2 text-sm text-slate-500">{selectedNode.subtitle}</p>}{selectedNode.description && <p className="mx-auto mt-5 max-w-xl whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{selectedNode.description}</p>}</div>
            </article>
          </section>
        )}
      </main>
      <footer className={"border-t px-4 py-6 text-center text-xs " + (darkMode ? "border-slate-700 bg-[#172338] text-slate-400" : "border-slate-200 bg-white text-slate-500")}>Preserving memories with Yearbuk</footer>
    </div>
  );
}
