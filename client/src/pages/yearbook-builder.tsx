import { useMemo, useState } from "react";
import { Layers3, Image, CalendarDays, Users, UserRound, Images, Type, ChevronDown, ChevronRight, Plus, Monitor, Tablet, Smartphone, Eye, Save, Globe2, Settings2, GripVertical, LayoutTemplate, Sparkles, Folder, FolderOpen, FileText, Trash2, Pencil, X, Check } from "lucide-react";

type SectionKey = "cover" | "sessions" | "groups" | "members" | "gallery" | "intro";
type ContentKind = "folder" | "user" | "memory" | "text";
type ContentNode = { id: string; name: string; kind: ContentKind; children: ContentNode[]; description?: string };

const starterSections: Array<{ id: SectionKey; label: string; detail: string; icon: typeof Image }> = [
  { id: "cover", label: "Featured cover", detail: "Main image and introduction", icon: Image },
  { id: "sessions", label: "Sessions", detail: "Academic or event years", icon: CalendarDays },
  { id: "groups", label: "Content structure", detail: "Your folders, people, and memories", icon: Layers3 },
  { id: "members", label: "People", detail: "Member directory and profiles", icon: Users },
  { id: "gallery", label: "Photo gallery", detail: "Albums and shared memories", icon: Images },
  { id: "intro", label: "Introduction", detail: "Text and welcome message", icon: Type },
];

const initialContent: ContentNode[] = [
  { id: "junior", name: "Junior Secondary School", kind: "folder", children: [
    { id: "jss1", name: "JSS 1", kind: "folder", children: [
      { id: "jss1-members", name: "Students", kind: "user", children: [] },
      { id: "jss1-memories", name: "Class memories", kind: "memory", children: [] },
    ] },
    { id: "jss2", name: "JSS 2", kind: "folder", children: [] },
  ] },
  { id: "senior", name: "Senior Secondary School", kind: "folder", children: [
    { id: "sss1", name: "SS 1", kind: "folder", children: [] },
  ] },
  { id: "staff", name: "Staff", kind: "folder", children: [
    { id: "staff-profiles", name: "Staff profiles", kind: "user", children: [] },
  ] },
];

const sampleMemories = [
  { id: "graduation", title: "Graduation Day", date: "June 2026", background: "linear-gradient(135deg, #243f68, #9aaec5)" },
  { id: "sports", title: "Sports Day", date: "March 2026", background: "linear-gradient(135deg, #315b57, #b4c6a6)" },
  { id: "science", title: "Science Fair", date: "February 2026", background: "linear-gradient(135deg, #55446e, #b8a8ce)" },
];

function findNode(nodes: ContentNode[], id: string): ContentNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = findNode(node.children, id);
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

function addToFolder(nodes: ContentNode[], parentId: string | null, child: ContentNode): ContentNode[] {
  if (!parentId) return [...nodes, child];
  return nodes.map((node) => node.id === parentId
    ? { ...node, children: [...node.children, child] }
    : { ...node, children: addToFolder(node.children, parentId, child) });
}

function kindLabel(kind: ContentKind) {
  return kind === "folder" ? "Folder" : kind === "user" ? "User / member" : kind === "memory" ? "Memory" : "Text content";
}

function kindIcon(kind: ContentKind) {
  return kind === "folder" ? Folder : kind === "user" ? UserRound : kind === "memory" ? Images : FileText;
}

export default function YearbookBuilder() {
  const [selected, setSelected] = useState<SectionKey>("cover");
  const [previewMode, setPreviewMode] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [content, setContent] = useState<ContentNode[]>(initialContent);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<string[]>(["junior", "jss1", "senior", "staff"]);
  const [newKind, setNewKind] = useState<ContentKind>("folder");
  const [newName, setNewName] = useState("");
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [featuredSource, setFeaturedSource] = useState<"upload" | "memory">("upload");
  const [featuredImage, setFeaturedImage] = useState("");
  const [selectedMemory, setSelectedMemory] = useState("");
  const [featuredTitle, setFeaturedTitle] = useState("A year worth remembering");
  const [featuredDescription, setFeaturedDescription] = useState("Your organization's defining moments, people, and stories belong here.");

  const activeMemory = sampleMemories.find((memory) => memory.id === selectedMemory);
  const featuredBackground = featuredImage
    ? `linear-gradient(to top, rgba(6,21,46,.92), rgba(16,44,82,.18)), url("${featuredImage}") center/cover`
    : activeMemory?.background || "linear-gradient(135deg, #1c3d70, #426a98)";
  const selectedNode = selectedNodeId ? findNode(content, selectedNodeId) : undefined;
  const targetFolderId = selectedNode?.kind === "folder" ? selectedNode.id : null;
  const previewItems = selectedNode?.kind === "folder" ? selectedNode.children : content;
  const selectedSection = starterSections.find((section) => section.id === selected) || starterSections[0];

  const addItem = () => {
    const name = newName.trim();
    if (!name) return;
    const parentId = targetFolderId;
    const node: ContentNode = { id: `${newKind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name, kind: newKind, children: [] };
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

  const renderTree = (nodes: ContentNode[], depth = 0): React.ReactNode => nodes.map((node) => {
    const Icon = kindIcon(node.kind);
    const expanded = expandedIds.includes(node.id);
    const active = selectedNodeId === node.id;
    return (
      <div key={node.id}>
        <div className={`group flex items-center gap-1 rounded-lg pr-1 transition ${active ? "bg-blue-500/15 ring-1 ring-blue-300/20" : "hover:bg-white/5"}`} style={{ paddingLeft: 8 + depth * 14 }}>
          {node.kind === "folder" ? (
            <button type="button" aria-label={expanded ? "Collapse folder" : "Expand folder"} onClick={() => setExpandedIds((ids) => expanded ? ids.filter((id) => id !== node.id) : [...ids, node.id])} className="p-1 text-white/45">{expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}</button>
          ) : <span className="w-5" />}
          <button type="button" onClick={() => { setSelectedNodeId(node.id); setSelected("groups"); setRenaming(false); }} className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-xs">
            <Icon className={`h-4 w-4 shrink-0 ${node.kind === "folder" ? "text-amber-200" : "text-blue-200/80"}`} />
            <span className={`truncate ${active ? "text-white" : "text-white/70"}`}>{node.name}</span>
          </button>
          <button type="button" title="Add inside this folder" onClick={() => { setSelectedNodeId(node.id); setSelected("groups"); setAdding(true); setNewKind("folder"); }} className="rounded p-1 text-white/25 opacity-0 hover:bg-white/10 hover:text-white group-hover:opacity-100"><Plus className="h-3.5 w-3.5" /></button>
        </div>
        {node.kind === "folder" && expanded && node.children.length > 0 && <div>{renderTree(node.children, depth + 1)}</div>}
      </div>
    );
  });

  return (
    <div className="min-h-[calc(100dvh-5rem)] bg-[#07152f] text-white">
      <div className="sticky top-20 z-20 border-b border-white/10 bg-[#07152f]/95 px-3 py-3 backdrop-blur-xl sm:px-5">
        <div className="mx-auto flex max-w-[1700px] flex-wrap items-center justify-between gap-3">
          <div className="min-w-0"><div className="flex items-center gap-2 text-xs text-blue-200/70"><span>Organization workspace</span><ChevronRight className="h-3 w-3" /><span>Experience builder</span></div><h1 className="mt-1 truncate text-lg font-semibold sm:text-xl">Untitled experience</h1><p className="text-xs text-white/50">Draft · Changes are not published</p></div>
          <div className="flex items-center gap-2"><span className="hidden rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/60 sm:inline-flex">Structure editor</span><button type="button" disabled className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white/45" title="Saving will be added in a later stage"><Save className="h-4 w-4" /> Save</button><button type="button" disabled className="inline-flex items-center gap-2 rounded-lg bg-blue-600/40 px-3 py-2 text-xs font-semibold text-blue-100/50" title="Publishing will be added in a later stage"><Globe2 className="h-4 w-4" /> Publish</button></div>
        </div>
      </div>

      <div className="mx-auto grid max-w-[1700px] grid-cols-1 gap-3 p-3 sm:p-4 xl:grid-cols-[270px_minmax(0,1fr)_270px]">
        <aside className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045]">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3"><div><p className="text-sm font-semibold">Structure</p><p className="text-[11px] text-white/45">Build your own hierarchy</p></div><button type="button" onClick={() => { setSelectedNodeId(null); setAdding(true); setNewKind("folder"); setSelected("groups"); }} className="rounded-lg border border-white/10 p-2 text-blue-100 hover:bg-white/10" title="Add to experience"><Plus className="h-4 w-4" /></button></div>
          <div className="space-y-1 p-2">
            <button type="button" onClick={() => { setSelected("cover"); setSelectedNodeId(null); }} className={`flex w-full items-center gap-2 rounded-xl px-3 py-3 text-left text-sm transition ${selected === "cover" ? "border border-blue-300/25 bg-blue-500/15 text-white" : "text-white/75 hover:bg-white/5"}`}><LayoutTemplate className="h-4 w-4 shrink-0 text-blue-200" /><span className="min-w-0 flex-1">Home page</span><ChevronDown className="h-3.5 w-3.5 text-white/40" /></button>
            <div className="mt-2 border-t border-white/10 pt-2"><div className="flex items-center justify-between px-2 py-2"><span className="text-[10px] font-semibold uppercase tracking-wider text-white/40">Your content</span><button type="button" onClick={() => { setSelectedNodeId(null); setAdding(true); setNewKind("folder"); setSelected("groups"); }} className="text-[10px] text-blue-200 hover:text-white">+ Add item</button></div>{renderTree(content)}</div>
            {adding && (
              <div className="mt-3 space-y-2 rounded-xl border border-blue-300/20 bg-blue-500/10 p-3">
                <div className="flex items-center justify-between"><p className="text-xs font-semibold text-white">{targetFolderId ? `Add inside ${selectedNode?.name}` : "Add to experience"}</p><button type="button" onClick={() => setAdding(false)} className="text-white/45 hover:text-white"><X className="h-3.5 w-3.5" /></button></div>
                <select value={newKind} onChange={(event) => setNewKind(event.target.value as ContentKind)} className="w-full rounded-lg border border-white/10 bg-[#10264a] px-2.5 py-2 text-xs text-white"><option value="folder">Folder</option><option value="user">User / member</option><option value="memory">Memory</option><option value="text">Text content</option></select>
                <input autoFocus value={newName} onChange={(event) => setNewName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") addItem(); }} placeholder={newKind === "folder" ? "e.g. Senior Secondary School" : newKind === "user" ? "e.g. Student profiles" : newKind === "memory" ? "e.g. Graduation Day" : "e.g. Welcome message"} className="w-full rounded-lg border border-white/10 bg-black/20 px-2.5 py-2 text-xs text-white outline-none placeholder:text-white/30 focus:border-blue-300/50" />
                <div className="flex gap-2"><button type="button" onClick={addItem} disabled={!newName.trim()} className="flex-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Add item</button><button type="button" onClick={() => setAdding(false)} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60">Cancel</button></div>
              </div>
            )}
          </div>
          <div className="border-t border-white/10 p-3"><div className="rounded-xl border border-dashed border-white/15 bg-black/10 p-3"><div className="flex items-center gap-2 text-xs font-medium text-white/70"><Layers3 className="h-3.5 w-3.5" /> Flexible structure</div><p className="mt-1 text-[11px] leading-relaxed text-white/35">Create folders inside folders, or add people, memories, and text content wherever you need them.</p></div></div>
        </aside>

        <main className="min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-[#0b1d3c]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3"><div><p className="text-sm font-semibold">Workspace preview</p><p className="text-[11px] text-white/45">A preview of the published experience — not a device emulator</p></div><div className="flex items-center gap-1 rounded-lg border border-white/10 bg-black/15 p-1">{([{ id: "desktop", icon: Monitor, label: "Desktop" }, { id: "tablet", icon: Tablet, label: "Tablet" }, { id: "mobile", icon: Smartphone, label: "Mobile" }] as const).map((mode) => { const Icon = mode.icon; return <button key={mode.id} type="button" onClick={() => setPreviewMode(mode.id)} aria-label={mode.label + " preview"} className={`rounded-md p-2 transition ${previewMode === mode.id ? "bg-white/15 text-white" : "text-white/40 hover:text-white"}`}><Icon className="h-4 w-4" /></button>; })}</div></div>
          <div className="overflow-x-auto bg-[#08162e] p-3 sm:p-5"><div className={`mx-auto min-h-[680px] overflow-hidden rounded-xl border border-white/10 bg-[#f7f8fb] text-slate-900 shadow-2xl transition-all duration-300 ${previewMode === "desktop" ? "w-full max-w-[1100px]" : previewMode === "tablet" ? "w-full max-w-[760px]" : "w-full max-w-[390px]"}`}>
            <div className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3"><div className="flex items-center gap-2"><div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0b2450] text-[10px] font-bold text-white">Y</div><span className="text-sm font-semibold tracking-tight">Organization name</span></div><span className="text-xs text-slate-500">Experience menu</span></div>
            <div className="p-4 sm:p-6">
              {selectedNode ? (
                <>
                  <button type="button" onClick={() => setSelectedNodeId(null)} className="mb-4 text-xs font-medium text-blue-700 hover:underline">← Back to experience</button>
                  <div className="mb-5"><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-700">{kindLabel(selectedNode.kind)}</p><h2 className="mt-1 text-2xl font-bold">{selectedNode.name}</h2><p className="mt-1 text-xs text-slate-500">{selectedNode.kind === "folder" ? "Explore the content in this folder." : selectedNode.kind === "user" ? "Member profiles will appear here." : selectedNode.kind === "memory" ? "Photos and stories for this memory will appear here." : "Your text content will appear here."}</p></div>
                  {selectedNode.kind === "folder" ? (
                    <div className="grid gap-3 sm:grid-cols-2">{selectedNode.children.length ? selectedNode.children.map((item) => { const Icon = kindIcon(item.kind); return <button key={item.id} type="button" onClick={() => setSelectedNodeId(item.id)} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-blue-300"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-700"><Icon className="h-5 w-5" /></div><span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-slate-800">{item.name}</span><span className="mt-1 block text-[11px] text-slate-500">{kindLabel(item.kind)}</span></span><ChevronRight className="h-4 w-4 text-slate-400" /></button>; }) : <div className="col-span-full rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center"><FolderOpen className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-2 text-sm font-semibold text-slate-600">This folder is empty</p><p className="mt-1 text-xs text-slate-400">Add a folder, person, memory, or text content from the Structure panel.</p></div>}</div>
                  ) : <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-700">{(() => { const Icon = kindIcon(selectedNode.kind); return <Icon className="h-6 w-6" />; })()}</div><p className="mt-3 text-sm font-semibold text-slate-700">{selectedNode.name}</p><p className="mt-1 text-xs text-slate-400">This content placeholder will be connected to its full editor next.</p></div>}
                </>
              ) : (
                <>
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-700">Digital yearbook</p><h2 className="mt-1 text-xl font-bold sm:text-2xl">Our people. Our stories.</h2></div><div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 shadow-sm">2025 / 2026 <ChevronDown className="ml-2 inline h-3 w-3" /></div></div>
                  <button type="button" onClick={() => { setSelected("cover"); setSelectedNodeId(null); }} className={`group relative block w-full overflow-hidden rounded-xl bg-cover bg-center text-left text-white ${selected === "cover" ? "ring-2 ring-blue-500 ring-offset-2 ring-offset-white" : ""}`} style={{ background: featuredBackground }}><div className="flex min-h-[220px] flex-col justify-end bg-gradient-to-t from-[#06152e]/90 via-[#102c52]/25 to-transparent p-5 sm:min-h-[290px] sm:p-8"><span className="mb-2 inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[10px] uppercase tracking-wider text-white/80"><Sparkles className="h-3 w-3" /> Featured moment</span><h3 className="max-w-xl text-2xl font-bold sm:text-4xl">{featuredTitle}</h3><p className="mt-2 max-w-lg text-xs text-white/75 sm:text-sm">{featuredDescription}</p></div></button>
                  <div className="mt-7"><div className="mb-3 flex items-center justify-between"><div><p className="text-sm font-bold">Explore our content</p><p className="mt-1 text-xs text-slate-500">Browse the folders and content created by this organization.</p></div><Layers3 className="h-5 w-5 text-blue-700" /></div>
                    {content.length ? <div className="grid gap-3 sm:grid-cols-2">{content.map((item) => { const Icon = kindIcon(item.kind); return <button key={item.id} type="button" onClick={() => setSelectedNodeId(item.id)} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-blue-300"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-700"><Icon className="h-5 w-5" /></div><span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-slate-700">{item.name}</span><span className="mt-1 block text-[10px] text-slate-400">{kindLabel(item.kind)}{item.kind === "folder" ? ` · ${item.children.length} items` : ""}</span></span><ChevronRight className="h-4 w-4 text-slate-400" /></button>; })}</div> : <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-400">Your organization has not added any content yet.</div>}
                  </div>
                </>
              )}
            </div>
            <div className="border-t border-slate-200 bg-white px-5 py-4 text-center text-[10px] text-slate-400">Created with Yearbuk</div>
          </div></div>
        </main>

        <aside className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045]">
          <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3"><Settings2 className="h-4 w-4 text-blue-200" /><div><p className="text-sm font-semibold">Properties</p><p className="text-[11px] text-white/45">Selected element settings</p></div></div>
          <div className="space-y-4 p-4">
            {selectedNode ? (
              <>
                <div><p className="text-xs font-semibold text-blue-100">Selected item</p><p className="mt-1 text-sm font-medium">{selectedNode.name}</p><p className="mt-1 text-xs text-white/45">{kindLabel(selectedNode.kind)}</p></div>
                {renaming ? <div className="space-y-2"><input autoFocus value={renameValue} onChange={(event) => setRenameValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") saveRename(); }} className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none focus:border-blue-300/50" /><div className="flex gap-2"><button type="button" onClick={saveRename} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold"><Check className="h-3.5 w-3.5" /> Save name</button><button type="button" onClick={() => setRenaming(false)} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60">Cancel</button></div></div> : <button type="button" onClick={() => { setRenameValue(selectedNode.name); setRenaming(true); }} className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-xs text-white/75 hover:bg-white/10"><Pencil className="h-3.5 w-3.5" /> Rename item</button>}
                {selectedNode.kind === "folder" && <button type="button" onClick={() => { setAdding(true); setNewKind("folder"); }} className="flex w-full items-center justify-center gap-2 rounded-lg border border-blue-300/20 bg-blue-500/10 px-3 py-2.5 text-xs text-blue-100 hover:bg-blue-500/20"><Plus className="h-3.5 w-3.5" /> Add inside this folder</button>}
                <button type="button" onClick={() => { setContent((current) => removeFromTree(current, selectedNode.id)); setSelectedNodeId(null); setRenaming(false); }} className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-300/15 bg-red-500/5 px-3 py-2.5 text-xs text-red-200/80 hover:bg-red-500/10"><Trash2 className="h-3.5 w-3.5" /> Delete item and its contents</button>
                <div className="rounded-xl border border-white/10 bg-black/10 p-3"><p className="text-xs font-medium text-white/65">Flexible nesting</p><p className="mt-1 text-[11px] leading-relaxed text-white/35">Folders can contain more folders or any supported content type. There is no fixed category list.</p></div>
              </>
            ) : selected === "cover" ? (
              <>
                <div><p className="text-xs font-semibold text-blue-100">Selected element</p><p className="mt-1 text-sm font-medium">Featured cover</p><p className="mt-1 text-xs leading-relaxed text-white/45">Main image and introduction</p></div>
                <div className="space-y-2"><label className="text-[11px] font-medium text-white/55" htmlFor="featured-title">Featured title</label><input id="featured-title" value={featuredTitle} onChange={(event) => setFeaturedTitle(event.target.value)} className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none placeholder:text-white/30 focus:border-blue-300/50" placeholder="Enter a title" /></div>
                <div className="space-y-2"><label className="text-[11px] font-medium text-white/55" htmlFor="featured-description">Description</label><textarea id="featured-description" value={featuredDescription} onChange={(event) => setFeaturedDescription(event.target.value)} rows={3} className="w-full resize-y rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none placeholder:text-white/30 focus:border-blue-300/50" placeholder="Add a short description" /></div>
                <div className="space-y-3"><div><p className="text-[11px] font-medium text-white/55">Featured image source</p><p className="mt-1 text-[10px] text-white/35">Upload a new image or choose a memory already in Yearbuk.</p></div><div className="grid grid-cols-2 gap-2 rounded-lg border border-white/10 bg-black/15 p-1"><button type="button" onClick={() => setFeaturedSource("upload")} className={`rounded-md px-2 py-2 text-[11px] font-medium transition ${featuredSource === "upload" ? "bg-white/15 text-white" : "text-white/45 hover:text-white"}`}>Upload image</button><button type="button" onClick={() => setFeaturedSource("memory")} className={`rounded-md px-2 py-2 text-[11px] font-medium transition ${featuredSource === "memory" ? "bg-white/15 text-white" : "text-white/45 hover:text-white"}`}>Choose memory</button></div>
                  {featuredSource === "upload" ? <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/20 bg-black/10 p-4 text-center transition hover:border-blue-200/50 hover:bg-white/[0.04]"><Image className="h-6 w-6 text-blue-200/70" /><span className="mt-2 text-xs font-medium text-white/75">{featuredImage ? "Choose a different image" : "Choose an image to upload"}</span><span className="mt-1 text-[10px] text-white/35">Image preview appears on the yearbook</span><input type="file" accept="image/*" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => { if (typeof reader.result === "string") { setFeaturedImage(reader.result); setSelectedMemory(""); } }; reader.readAsDataURL(file); }} /></label> : <div className="space-y-2"><p className="text-[10px] text-white/40">Sample memories for layout preview. Connecting your organization memory library comes next.</p>{sampleMemories.map((memory) => <button key={memory.id} type="button" onClick={() => { setSelectedMemory(memory.id); setFeaturedImage(""); }} className={`flex w-full items-center gap-3 rounded-lg border p-2 text-left transition ${selectedMemory === memory.id ? "border-blue-300/50 bg-blue-500/10" : "border-white/10 bg-black/10 hover:bg-white/[0.04]"}`}><span className="h-10 w-12 shrink-0 rounded-md" style={{ background: memory.background }} /><span className="min-w-0 flex-1"><span className="block text-xs font-medium text-white/80">{memory.title}</span><span className="mt-0.5 block text-[10px] text-white/40">{memory.date}</span></span>{selectedMemory === memory.id && <span className="text-[10px] text-blue-200">Selected</span>}</button>)}</div>}
                  {(featuredImage || activeMemory) && <button type="button" onClick={() => { setFeaturedImage(""); setSelectedMemory(""); }} className="text-[10px] text-white/45 underline underline-offset-4 hover:text-white/80">Remove featured image</button>}
                </div>
              </>
            ) : <div><p className="text-xs font-semibold text-blue-100">{selectedSection.label}</p><p className="mt-2 text-xs leading-relaxed text-white/45">Select an item in the content tree to edit its name and structure.</p></div>}
            <div className="rounded-xl border border-white/10 bg-black/10 p-3"><div className="flex items-center gap-2 text-xs font-medium text-white/65"><Eye className="h-3.5 w-3.5" /> Preview behavior</div><p className="mt-1 text-[11px] text-white/35">Select a folder in the preview to browse its contents. Saving, publishing, and real content connections are not enabled yet.</p></div>
          </div>
        </aside>
      </div>
      <div className="mx-auto max-w-[1700px] px-4 pb-6"><div className="flex items-center gap-2 text-[11px] text-white/35"><Sparkles className="h-3.5 w-3.5" /> Folder creation, nested structure, renaming, deletion, and preview navigation work locally in this builder. Persistent saving and live user/memory connections come next.</div></div>
    </div>
  );
}
