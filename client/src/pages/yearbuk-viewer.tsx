import { useEffect, useState } from "react";
import { useRoute } from "wouter";
import { ChevronLeft, ChevronRight, GraduationCap, Images, Layers3, UserRound } from "lucide-react";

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
    <div className="min-h-screen bg-[#f5f7fb] text-slate-900">
      <header className="border-b border-slate-200 bg-white px-4 py-3 shadow-sm sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          {organization?.logo ? <img src={organization.logo} alt="" className="h-10 w-10 rounded-lg object-cover" /> : <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0b2450] font-bold text-white">{(organization?.name || "Y").charAt(0)}</div>}
          <div className="min-w-0"><p className="truncate text-sm font-semibold">{organization?.name || "Yearbuk"}</p><p className="text-xs text-slate-500">Interactive Yearbuk</p></div>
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
      <footer className="border-t border-slate-200 bg-white px-4 py-6 text-center text-xs text-slate-500">Preserving memories with Yearbuk</footer>
    </div>
  );
}
