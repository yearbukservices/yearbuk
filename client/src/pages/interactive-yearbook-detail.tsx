import { useMemo, useState } from "react";
import { useParams, useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Plus, Trash2, Save, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, LayoutTemplate, Image, Users, Type, BookOpen, Eye, Pencil, Loader2 } from "lucide-react";

type PageTemplate = "cover" | "profiles-grid" | "photo-story" | "text-feature";
type SlidePage = {
  id: string;
  templateKey: PageTemplate;
  title: string;
  pageOrder: number;
  content: Record<string, any>;
};
type YearbukData = {
  yearbook: { id: string; title: string; description: string | null; status: string; visibility: string };
  canManage: boolean;
};
const TEMPLATES: Array<{ key: PageTemplate; name: string; description: string; icon: typeof BookOpen; style: string }> = [
  { key: "cover", name: "Cover page", description: "A bold opening page for a Yearbuk or section.", icon: BookOpen, style: "from-blue-700 to-indigo-950" },
  { key: "profiles-grid", name: "Profiles grid", description: "Arrange student profiles in a clean grid.", icon: Users, style: "from-violet-700 to-fuchsia-950" },
  { key: "photo-story", name: "Photo story", description: "A large image with a caption and supporting text.", icon: Image, style: "from-emerald-700 to-teal-950" },
  { key: "text-feature", name: "Text feature", description: "A designed page for messages, stories and highlights.", icon: Type, style: "from-amber-700 to-orange-950" },
];
const defaultContent = (key: PageTemplate) => ({
  heading: key === "cover" ? "Our Story" : key === "profiles-grid" ? "Meet the Class" : key === "photo-story" ? "Moments to Remember" : "A Message to Remember",
  subtitle: key === "cover" ? "A year worth remembering" : "",
  body: "",
  imageUrl: "",
  imageCaption: "",
  columns: 3,
  profiles: "",
});
const emptyPageTitle = (key: PageTemplate) => TEMPLATES.find((item) => item.key === key)?.name || "New page";

export default function InteractiveYearbookDetailPage() {
  const { yearbookId } = useParams<{ yearbookId: string }>();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);

  const { data, isLoading, isError } = useQuery<YearbukData>({
    queryKey: ["/api/interactive-yearbooks", yearbookId],
    enabled: !!yearbookId,
  });
  const { data: pageData, isLoading: pagesLoading } = useQuery<{ pages: SlidePage[] }>({
    queryKey: ["/api/interactive-yearbooks", yearbookId, "pages"],
    enabled: !!yearbookId && !!data?.canManage,
    queryFn: async () => {
      const response = await fetch(`/api/interactive-yearbooks/${yearbookId}/pages`, { credentials: "include" });
      if (!response.ok) throw new Error("Could not load Yearbuk pages");
      return response.json();
    },
  });
  const pages = useMemo(() => [...(pageData?.pages || [])].sort((a, b) => a.pageOrder - b.pageOrder), [pageData?.pages]);
  const selectedPage = pages.find((page) => page.id === selectedPageId) || pages[0] || null;
  const selectedIndex = selectedPage ? pages.findIndex((page) => page.id === selectedPage.id) : -1;

  const createPage = useMutation({
    mutationFn: async (templateKey: PageTemplate) => {
      const response = await apiRequest("POST", `/api/interactive-yearbooks/${yearbookId}/pages`, {
        templateKey, title: emptyPageTitle(templateKey), content: defaultContent(templateKey),
      });
      return response.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId, "pages"] });
      setSelectedPageId(result.page.id);
      setShowTemplates(false);
      setPreviewMode(false);
      toast({ title: "Page added", description: "Your new slide is ready to edit." });
    },
    onError: (error: any) => toast({ title: "Could not add page", description: error.message, variant: "destructive" }),
  });
  const savePage = useMutation({
    mutationFn: async (page: SlidePage) => {
      const response = await apiRequest("PATCH", `/api/interactive-yearbooks/${yearbookId}/pages/${page.id}`, {
        title: page.title, content: page.content,
      });
      return response.json();
    },
    onSuccess: (result) => {
      queryClient.setQueryData(["/api/interactive-yearbooks", yearbookId, "pages"], (old: any) => ({
        pages: (old?.pages || []).map((page: SlidePage) => page.id === result.page.id ? result.page : page),
      }));
      toast({ title: "Page saved" });
    },
    onError: (error: any) => toast({ title: "Could not save page", description: error.message, variant: "destructive" }),
  });
  const deletePage = useMutation({
    mutationFn: async (pageId: string) => {
      const response = await apiRequest("DELETE", `/api/interactive-yearbooks/${yearbookId}/pages/${pageId}`);
      return response.json();
    },
    onSuccess: () => {
      setSelectedPageId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId, "pages"] });
      toast({ title: "Page deleted" });
    },
    onError: (error: any) => toast({ title: "Could not delete page", description: error.message, variant: "destructive" }),
  });

  const updateSelected = (patch: Partial<SlidePage>) => {
    if (!selectedPage) return;
    queryClient.setQueryData(["/api/interactive-yearbooks", yearbookId, "pages"], (old: any) => ({
      pages: (old?.pages || []).map((page: SlidePage) => page.id === selectedPage.id ? { ...page, ...patch } : page),
    }));
  };
  const updateContent = (patch: Record<string, any>) => {
    if (selectedPage) updateSelected({ content: { ...selectedPage.content, ...patch } });
  };
  const movePage = async (direction: -1 | 1) => {
    if (selectedIndex < 0) return;
    const target = pages[selectedIndex + direction];
    if (!target) return;
    const current = pages[selectedIndex];
    await Promise.all([
      apiRequest("PATCH", `/api/interactive-yearbooks/${yearbookId}/pages/${current.id}`, { pageOrder: target.pageOrder }),
      apiRequest("PATCH", `/api/interactive-yearbooks/${yearbookId}/pages/${target.id}`, { pageOrder: current.pageOrder }),
    ]);
    await queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId, "pages"] });
    setSelectedPageId(current.id);
  };

  if (isLoading || pagesLoading) return <main className="min-h-screen bg-slate-950 p-8 text-center text-white">Loading Yearbuk Studio…</main>;
  if (isError || !data?.yearbook) return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-center text-white">
      <h1 className="text-xl font-semibold">Yearbuk unavailable</h1>
      <p className="mt-2 text-sm text-slate-300">This Yearbuk may be unavailable to your account.</p>
      <Button className="mt-5" onClick={() => setLocation("/interactive-yearbooks")}><ArrowLeft className="mr-2 h-4 w-4" />Back to Yearbuks</Button>
    </main>
  );
  if (!data.canManage) return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-center text-white">
      <h1 className="text-xl font-semibold">Yearbuk viewer coming next</h1>
      <p className="mt-2 text-sm text-slate-300">The slide editor is currently available to the organization managing this Yearbuk.</p>
      <Button className="mt-5" onClick={() => setLocation("/interactive-yearbooks")}>Back to Yearbuks</Button>
    </main>
  );

  const content = selectedPage?.content || {};
  const template = TEMPLATES.find((item) => item.key === selectedPage?.templateKey) || TEMPLATES[0];
  const profileNames = String(content.profiles || "").split("\n").map((name) => name.trim()).filter(Boolean);

  return (
    <main className="min-h-screen bg-[#071326] text-white">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#08172b]/95 px-4 py-3 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Button size="sm" variant="ghost" onClick={() => setLocation("/interactive-yearbooks")}><ArrowLeft className="mr-1 h-4 w-4" />Back</Button>
            <div className="min-w-0"><p className="text-xs uppercase tracking-wider text-blue-300">Yearbuk Studio</p><h1 className="truncate text-lg font-semibold">{data.yearbook.title}</h1></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant={previewMode ? "default" : "outline"} onClick={() => setPreviewMode(!previewMode)}><Eye className="mr-2 h-4 w-4" />{previewMode ? "Edit page" : "Preview"}</Button>
            <Button size="sm" onClick={() => setShowTemplates(true)}><Plus className="mr-2 h-4 w-4" />New page</Button>
            {selectedPage && !previewMode && <Button size="sm" onClick={() => savePage.mutate(selectedPage)} disabled={savePage.isPending}><Save className="mr-2 h-4 w-4" />{savePage.isPending ? "Saving…" : "Save page"}</Button>}
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1500px] gap-4 p-3 sm:p-5 lg:grid-cols-[250px_minmax(0,1fr)_300px]">
        <aside className="space-y-3">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Slides <span className="text-xs text-slate-400">({pages.length})</span></h2><Button size="sm" variant="outline" onClick={() => setShowTemplates(true)}><Plus className="h-4 w-4" /></Button></div>
          {pages.length === 0 ? <div className="rounded-xl border border-dashed border-white/20 p-4 text-sm text-slate-400">Your Yearbuk is empty. Add your first designed page to begin.</div> : pages.map((page, index) => {
            const item = TEMPLATES.find((entry) => entry.key === page.templateKey) || TEMPLATES[0];
            return <button key={page.id} onClick={() => { setSelectedPageId(page.id); setPreviewMode(false); }} className={`w-full rounded-xl border p-3 text-left transition ${selectedPage?.id === page.id ? "border-blue-400 bg-blue-500/15" : "border-white/10 bg-white/[0.04] hover:bg-white/[0.08]"}`}>
              <div className={`mb-2 flex h-20 items-center justify-center rounded-lg bg-gradient-to-br ${item.style}`}><item.icon className="h-7 w-7 text-white/90" /></div>
              <p className="text-xs text-slate-400">Slide {index + 1} · {item.name}</p><p className="truncate text-sm font-medium">{page.title}</p>
            </button>;
          })}
        </aside>

        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{previewMode ? "Slide preview" : "Page canvas"}</h2>
            {selectedPage && <div className="flex items-center gap-1">
              <Button size="icon" variant="outline" disabled={selectedIndex <= 0} onClick={() => movePage(-1)} aria-label="Move page up"><ChevronUp className="h-4 w-4" /></Button>
              <Button size="icon" variant="outline" disabled={selectedIndex >= pages.length - 1} onClick={() => movePage(1)} aria-label="Move page down"><ChevronDown className="h-4 w-4" /></Button>
              <Button size="icon" variant="destructive" onClick={() => { if (window.confirm("Delete this page permanently?")) deletePage.mutate(selectedPage.id); }} disabled={deletePage.isPending} aria-label="Delete page"><Trash2 className="h-4 w-4" /></Button>
            </div>}
          </div>
          {!selectedPage ? <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/20 bg-white/[0.03] p-8 text-center"><LayoutTemplate className="mb-4 h-12 w-12 text-blue-300" /><h3 className="text-xl font-semibold">Start building your Yearbuk</h3><p className="mt-2 max-w-md text-sm text-slate-400">Choose one of the four page designs. You can reuse designs and arrange pages in any order.</p><Button className="mt-5" onClick={() => setShowTemplates(true)}><Plus className="mr-2 h-4 w-4" />Choose a page design</Button></div> :
            <div className="overflow-hidden rounded-2xl border border-white/15 bg-[#f7f8fc] text-slate-900 shadow-2xl">
              <div className={`relative flex aspect-[16/9] min-h-[320px] flex-col overflow-hidden p-6 sm:p-10 ${selectedPage.templateKey === "cover" ? "justify-center bg-gradient-to-br from-[#102c59] via-[#214d85] to-[#101d3a] text-white" : selectedPage.templateKey === "profiles-grid" ? "bg-slate-50" : selectedPage.templateKey === "photo-story" ? "bg-[#eaf3ef]" : "bg-[#fff8ed]"}`}>
                {selectedPage.templateKey === "cover" && <div className="absolute -right-12 -top-16 h-64 w-64 rounded-full border-[30px] border-white/10" />}
                <p className={`relative text-xs font-bold uppercase tracking-[0.25em] ${selectedPage.templateKey === "cover" ? "text-blue-200" : "text-blue-700"}`}>{data.yearbook.title}</p>
                <h2 className="relative mt-4 max-w-3xl break-words text-3xl font-black leading-tight sm:text-5xl">{content.heading || selectedPage.title}</h2>
                {content.subtitle && <p className={`relative mt-3 max-w-2xl text-base sm:text-xl ${selectedPage.templateKey === "cover" ? "text-blue-100" : "text-slate-600"}`}>{content.subtitle}</p>}
                {selectedPage.templateKey === "profiles-grid" && <div className={`relative mt-6 grid gap-3 ${Number(content.columns) === 2 ? "grid-cols-2" : Number(content.columns) === 4 ? "grid-cols-4" : "grid-cols-3"}`}>{(profileNames.length ? profileNames : ["Student name", "Student name", "Student name", "Student name", "Student name", "Student name"]).slice(0, 12).map((name, i) => <div key={i} className="rounded-xl border border-slate-200 bg-white p-3 text-center shadow-sm"><div className="mx-auto mb-2 h-10 w-10 rounded-full bg-gradient-to-br from-blue-200 to-indigo-300" /><p className="truncate text-xs font-semibold">{name}</p></div>)}</div>}
                {selectedPage.templateKey === "photo-story" && <div className="relative mt-5 flex min-h-32 flex-1 items-center justify-center overflow-hidden rounded-xl bg-slate-200">{content.imageUrl ? <img src={content.imageUrl} alt={content.imageCaption || content.heading} className="max-h-64 w-full object-cover" /> : <div className="text-center text-slate-500"><Image className="mx-auto mb-2 h-10 w-10" /><span className="text-sm">Your featured image will appear here</span></div>}</div>}
                {selectedPage.templateKey === "text-feature" && <div className="relative mt-6 max-w-3xl whitespace-pre-wrap text-sm leading-7 text-slate-700 sm:text-base">{content.body || "Your story, message or special feature will appear here."}</div>}
                {selectedPage.templateKey === "photo-story" && content.imageCaption && <p className="relative mt-3 text-sm italic text-slate-600">{content.imageCaption}</p>}
                {selectedPage.templateKey === "cover" && <p className="relative mt-8 text-xs uppercase tracking-widest text-blue-200">A collection of memories</p>}
              </div>
            </div>
          }
          {selectedPage && <div className="flex items-center justify-between text-xs text-slate-400"><span>Slide {selectedIndex + 1} of {pages.length}</span><div className="flex gap-2"><Button size="sm" variant="outline" disabled={selectedIndex <= 0} onClick={() => setSelectedPageId(pages[selectedIndex - 1].id)}><ChevronLeft className="h-4 w-4" />Previous</Button><Button size="sm" variant="outline" disabled={selectedIndex >= pages.length - 1} onClick={() => setSelectedPageId(pages[selectedIndex + 1].id)}>Next<ChevronRight className="h-4 w-4" /></Button></div></div>}
        </section>

        <aside className="space-y-4">
          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
            <div className="mb-3 flex items-center gap-2"><Pencil className="h-4 w-4 text-blue-300" /><h2 className="font-semibold">Page content</h2></div>
            {!selectedPage ? <p className="text-sm text-slate-400">Select or create a slide to edit its content.</p> : previewMode ? <p className="text-sm text-slate-400">Switch to Edit page to change this slide.</p> : <div className="space-y-3">
              <label className="block text-xs font-medium text-slate-300">Page name<input value={selectedPage.title} onChange={(e) => updateSelected({ title: e.target.value })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label>
              <label className="block text-xs font-medium text-slate-300">Main heading<input value={content.heading || ""} onChange={(e) => updateContent({ heading: e.target.value })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label>
              <label className="block text-xs font-medium text-slate-300">Subtitle / supporting line<input value={content.subtitle || ""} onChange={(e) => updateContent({ subtitle: e.target.value })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label>
              {selectedPage.templateKey === "profiles-grid" && <>
                <label className="block text-xs font-medium text-slate-300">Grid columns<select value={String(content.columns || 3)} onChange={(e) => updateContent({ columns: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"><option value="2">2 columns</option><option value="3">3 columns</option><option value="4">4 columns</option></select></label>
                <label className="block text-xs font-medium text-slate-300">Student names / profile placeholders<textarea rows={7} value={content.profiles || ""} onChange={(e) => updateContent({ profiles: e.target.value })} placeholder="Enter one name per line" className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label>
                <p className="text-xs text-slate-500">The grid is a starting point. Profile records and richer drag-and-drop placement will be added in the next stage.</p>
              </>}
              {selectedPage.templateKey === "photo-story" && <>
                <label className="block text-xs font-medium text-slate-300">Image URL<input value={content.imageUrl || ""} onChange={(e) => updateContent({ imageUrl: e.target.value })} placeholder="Paste an image URL" className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label>
                <label className="block text-xs font-medium text-slate-300">Image caption<input value={content.imageCaption || ""} onChange={(e) => updateContent({ imageCaption: e.target.value })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label>
              </>}
              {selectedPage.templateKey === "text-feature" && <label className="block text-xs font-medium text-slate-300">Story / message<textarea rows={9} value={content.body || ""} onChange={(e) => updateContent({ body: e.target.value })} placeholder="Write the story or message for this page…" className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label>}
              <Button className="w-full" onClick={() => savePage.mutate(selectedPage)} disabled={savePage.isPending}><Save className="mr-2 h-4 w-4" />{savePage.isPending ? "Saving…" : "Save changes"}</Button>
            </div>}
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
            <h3 className="font-semibold">About the page designs</h3>
            <p className="mt-2 text-sm leading-6 text-slate-400">These four reusable layouts are the first building blocks. Add them in any combination, edit each page independently, then arrange the slides in the order you want.</p>
          </div>
        </aside>
      </div>

      {showTemplates && <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowTemplates(false); }}>
        <div className="w-full max-w-3xl rounded-2xl border border-white/15 bg-[#0c1c32] p-5 shadow-2xl">
          <div className="mb-4 flex items-start justify-between"><div><h2 className="text-xl font-bold">Choose a page design</h2><p className="mt-1 text-sm text-slate-400">You can reuse any design as many times as you need.</p></div><Button size="sm" variant="ghost" onClick={() => setShowTemplates(false)}>Close</Button></div>
          <div className="grid gap-3 sm:grid-cols-2">{TEMPLATES.map((item) => <button key={item.key} disabled={createPage.isPending} onClick={() => createPage.mutate(item.key)} className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left transition hover:border-blue-400 hover:bg-white/[0.08]">
            <div className={`mb-3 flex h-28 items-center justify-center rounded-lg bg-gradient-to-br ${item.style}`}><item.icon className="h-9 w-9 text-white" /></div><h3 className="font-semibold">{item.name}</h3><p className="mt-1 text-sm text-slate-400">{item.description}</p>
          </button>)}</div>
          {createPage.isPending && <p className="mt-4 flex items-center justify-center text-sm text-blue-200"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Creating page…</p>}
        </div>
      </div>}
    </main>
  );
}
