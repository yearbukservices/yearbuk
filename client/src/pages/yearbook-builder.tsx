import { useState } from "react";
import { Layers3, Image, CalendarDays, Users, UserRound, Images, Type, ChevronDown, ChevronRight, Plus, Monitor, Tablet, Smartphone, Eye, Save, Globe2, Settings2, GripVertical, LayoutTemplate, Sparkles } from "lucide-react";

type SectionKey = "cover" | "sessions" | "groups" | "members" | "gallery" | "intro";

const starterSections: Array<{ id: SectionKey; label: string; detail: string; icon: typeof Image }> = [
  { id: "cover", label: "Featured cover", detail: "Main image and introduction", icon: Image },
  { id: "sessions", label: "Sessions", detail: "Academic or event years", icon: CalendarDays },
  { id: "groups", label: "Groups", detail: "Classes, departments, teams…", icon: Layers3 },
  { id: "members", label: "People", detail: "Member directory and profiles", icon: Users },
  { id: "gallery", label: "Photo gallery", detail: "Albums and shared memories", icon: Images },
  { id: "intro", label: "Introduction", detail: "Text and welcome message", icon: Type },
];

const starterGroups = ["Class of 2026", "Class of 2025", "Class of 2024"];

const sampleMemories = [
  { id: "graduation", title: "Graduation Day", date: "June 2026", background: "linear-gradient(135deg, #243f68, #9aaec5)" },
  { id: "sports", title: "Sports Day", date: "March 2026", background: "linear-gradient(135deg, #315b57, #b4c6a6)" },
  { id: "science", title: "Science Fair", date: "February 2026", background: "linear-gradient(135deg, #55446e, #b8a8ce)" },
];

export default function YearbookBuilder() {
  const [selected, setSelected] = useState<SectionKey>("cover");
  const [previewMode, setPreviewMode] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [expandedGroups, setExpandedGroups] = useState(true);
  const [featuredSource, setFeaturedSource] = useState<"upload" | "memory">("upload");
  const [featuredImage, setFeaturedImage] = useState("");
  const [selectedMemory, setSelectedMemory] = useState("");
  const [featuredTitle, setFeaturedTitle] = useState("A year worth remembering");
  const [featuredDescription, setFeaturedDescription] = useState("Your organization's defining moments, people, and stories belong here.");
  const activeMemory = sampleMemories.find((memory) => memory.id === selectedMemory);
  const featuredBackground = featuredImage
    ? `linear-gradient(to top, rgba(6,21,46,.92), rgba(16,44,82,.18)), url("${featuredImage}") center/cover`
    : activeMemory?.background || "linear-gradient(135deg, #1c3d70, #426a98)";

  const selectedSection = starterSections.find((section) => section.id === selected) || starterSections[0];

  return (
    <div className="min-h-[calc(100dvh-5rem)] bg-[#07152f] text-white">
      <div className="sticky top-20 z-20 border-b border-white/10 bg-[#07152f]/95 px-3 py-3 backdrop-blur-xl sm:px-5">
        <div className="mx-auto flex max-w-[1700px] flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-blue-200/70">
              <span>Organization workspace</span><ChevronRight className="h-3 w-3" /><span>Experience builder</span>
            </div>
            <h1 className="mt-1 truncate text-lg font-semibold sm:text-xl">Untitled experience</h1>
            <p className="text-xs text-white/50">Draft · Changes are not published</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/60 sm:inline-flex">Skeleton workspace</span>
            <button type="button" disabled className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white/45" title="Saving will be added in a later stage"><Save className="h-4 w-4" /> Save</button>
            <button type="button" disabled className="inline-flex items-center gap-2 rounded-lg bg-blue-600/40 px-3 py-2 text-xs font-semibold text-blue-100/50" title="Publishing will be added in a later stage"><Globe2 className="h-4 w-4" /> Publish</button>
          </div>
        </div>
      </div>

      <div className="mx-auto grid max-w-[1700px] grid-cols-1 gap-3 p-3 sm:p-4 xl:grid-cols-[250px_minmax(0,1fr)_270px]">
        <aside className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045]">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <div><p className="text-sm font-semibold">Structure</p><p className="text-[11px] text-white/45">Your experience outline</p></div>
            <button type="button" disabled className="rounded-lg border border-white/10 p-2 text-white/35" title="Adding sections comes later"><Plus className="h-4 w-4" /></button>
          </div>
          <div className="space-y-1 p-2">
            <button type="button" onClick={() => setSelected("cover")} className={`flex w-full items-center gap-2 rounded-xl px-3 py-3 text-left text-sm transition ${selected === "cover" ? "border border-blue-300/25 bg-blue-500/15 text-white" : "text-white/75 hover:bg-white/5"}`}>
              <LayoutTemplate className="h-4 w-4 shrink-0 text-blue-200" /><span className="min-w-0 flex-1">Home page</span><ChevronDown className="h-3.5 w-3.5 text-white/40" />
            </button>
            <div className="space-y-1 pl-3">
              {starterSections.slice(1).map((section) => {
                const Icon = section.icon;
                return <button key={section.id} type="button" onClick={() => setSelected(section.id)} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs transition ${selected === section.id ? "bg-blue-500/15 text-white ring-1 ring-blue-300/20" : "text-white/60 hover:bg-white/5 hover:text-white"}`}>
                  <GripVertical className="h-3 w-3 text-white/20" /><Icon className="h-4 w-4 shrink-0 text-blue-200/80" /><span className="flex-1">{section.label}</span>
                </button>;
              })}
            </div>
            <div className="mt-3 border-t border-white/10 pt-3">
              <button type="button" onClick={() => setExpandedGroups(!expandedGroups)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-white/65">
                {expandedGroups ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />} Example content groups
              </button>
              {expandedGroups && <div className="space-y-1 pl-8">{starterGroups.map((group) => <div key={group} className="rounded-lg px-2 py-2 text-xs text-white/40">{group}</div>)}</div>}
            </div>
          </div>
          <div className="border-t border-white/10 p-3">
            <div className="rounded-xl border border-dashed border-white/15 bg-black/10 p-3">
              <div className="flex items-center gap-2 text-xs font-medium text-white/70"><Plus className="h-3.5 w-3.5" /> Add a section</div>
              <p className="mt-1 text-[11px] leading-relaxed text-white/35">Section creation and reordering will be enabled in the next stage.</p>
            </div>
          </div>
        </aside>

        <main className="min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-[#0b1d3c]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
            <div><p className="text-sm font-semibold">Workspace preview</p><p className="text-[11px] text-white/45">A preview of the published experience — not a device emulator</p></div>
            <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-black/15 p-1">
              {([{ id: "desktop", icon: Monitor, label: "Desktop" }, { id: "tablet", icon: Tablet, label: "Tablet" }, { id: "mobile", icon: Smartphone, label: "Mobile" }] as const).map((mode) => {
                const Icon = mode.icon;
                return <button key={mode.id} type="button" onClick={() => setPreviewMode(mode.id)} aria-label={mode.label + " preview"} className={`rounded-md p-2 transition ${previewMode === mode.id ? "bg-white/15 text-white" : "text-white/40 hover:text-white"}`}><Icon className="h-4 w-4" /></button>;
              })}
            </div>
          </div>
          <div className="overflow-x-auto bg-[#08162e] p-3 sm:p-5">
            <div className={`mx-auto min-h-[680px] overflow-hidden rounded-xl border border-white/10 bg-[#f7f8fb] text-slate-900 shadow-2xl transition-all duration-300 ${previewMode === "desktop" ? "w-full max-w-[1100px]" : previewMode === "tablet" ? "w-full max-w-[760px]" : "w-full max-w-[390px]"}`}>
              <div className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
                <div className="flex items-center gap-2"><div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0b2450] text-[10px] font-bold text-white">Y</div><span className="text-sm font-semibold tracking-tight">Organization name</span></div>
                <span className="text-xs text-slate-500">Experience menu</span>
              </div>
              <div className="p-4 sm:p-6">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-blue-700">Digital yearbook</p><h2 className="mt-1 text-xl font-bold sm:text-2xl">Our people. Our stories.</h2></div>
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 shadow-sm">2025 / 2026 <ChevronDown className="ml-2 inline h-3 w-3" /></div>
                </div>
                <button type="button" onClick={() => setSelected("cover")} className={`group relative block w-full overflow-hidden rounded-xl bg-cover bg-center text-left text-white ${selected === "cover" ? "ring-2 ring-blue-500 ring-offset-2 ring-offset-white" : ""}`} style={{ background: featuredBackground }}>
                  <div className="flex min-h-[220px] flex-col justify-end bg-gradient-to-t from-[#06152e]/90 via-[#102c52]/25 to-transparent p-5 sm:min-h-[290px] sm:p-8">
                    <span className="mb-2 inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[10px] uppercase tracking-wider text-white/80"><Sparkles className="h-3 w-3" /> Featured moment</span>
                    <h3 className="max-w-xl text-2xl font-bold sm:text-4xl">{featuredTitle}</h3>
                    <p className="mt-2 max-w-lg text-xs text-white/75 sm:text-sm">{featuredDescription}</p>
                  </div>
                </button>
                <div className="mt-7 grid gap-5 lg:grid-cols-[1fr_1fr]">
                  <button type="button" onClick={() => setSelected("groups")} className={`rounded-xl border bg-white p-4 text-left shadow-sm ${selected === "groups" ? "border-blue-500 ring-2 ring-blue-100" : "border-slate-200"}`}>
                    <div className="mb-3 flex items-center justify-between"><div><p className="text-sm font-bold">Explore our groups</p><p className="mt-1 text-xs text-slate-500">Browse the communities within this experience.</p></div><Users className="h-5 w-5 text-blue-700" /></div>
                    <div className="space-y-2">{["Group One", "Group Two", "Group Three"].map((item, index) => <div key={item} className="flex items-center gap-3 rounded-lg border border-slate-100 bg-slate-50 p-3"><div className="h-10 w-10 rounded-lg bg-gradient-to-br from-slate-200 to-blue-100" /><span className="flex-1 text-xs font-semibold text-slate-700">{item}</span><ChevronRight className="h-4 w-4 text-slate-400" /></div>)}</div>
                  </button>
                  <div className="space-y-4">
                    <button type="button" onClick={() => setSelected("members")} className={`w-full rounded-xl border bg-white p-4 text-left shadow-sm ${selected === "members" ? "border-blue-500 ring-2 ring-blue-100" : "border-slate-200"}`}>
                      <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 text-blue-700"><UserRound className="h-5 w-5" /></div><div><p className="text-sm font-bold">Meet the people</p><p className="mt-1 text-xs text-slate-500">Profiles and member directory</p></div></div>
                    </button>
                    <button type="button" onClick={() => setSelected("gallery")} className={`w-full rounded-xl border bg-white p-4 text-left shadow-sm ${selected === "gallery" ? "border-blue-500 ring-2 ring-blue-100" : "border-slate-200"}`}>
                      <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-blue-700"><Images className="h-5 w-5" /></div><div><p className="text-sm font-bold">Moments together</p><p className="mt-1 text-xs text-slate-500">Albums, events, and memories</p></div></div>
                    </button>
                    <button type="button" onClick={() => setSelected("intro")} className={`w-full rounded-xl border bg-white p-4 text-left shadow-sm ${selected === "intro" ? "border-blue-500 ring-2 ring-blue-100" : "border-slate-200"}`}>
                      <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-blue-700"><Type className="h-5 w-5 text-blue-700" /></div><div><p className="text-sm font-bold">A message from us</p><p className="mt-1 text-xs text-slate-500">Welcome notes and introductions</p></div></div>
                    </button>
                  </div>
                </div>
                <div className="mt-7 rounded-xl border border-dashed border-slate-300 bg-white p-5 text-center"><p className="text-sm font-semibold text-slate-600">More of your story goes here</p><p className="mt-1 text-xs text-slate-400">Additional sections will appear as your organization builds its experience.</p></div>
              </div>
              <div className="border-t border-slate-200 bg-white px-5 py-4 text-center text-[10px] text-slate-400">Created with Yearbuk</div>
            </div>
          </div>
        </main>

        <aside className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045]">
          <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3"><Settings2 className="h-4 w-4 text-blue-200" /><div><p className="text-sm font-semibold">Properties</p><p className="text-[11px] text-white/45">Selected element settings</p></div></div>
          <div className="space-y-4 p-4">
            <div><p className="text-xs font-semibold text-blue-100">Selected element</p><p className="mt-1 text-sm font-medium">{selectedSection.label}</p><p className="mt-1 text-xs leading-relaxed text-white/45">{selectedSection.detail}</p></div>
            {selected === "cover" ? (
              <>
                <div className="space-y-2">
                  <label className="text-[11px] font-medium text-white/55" htmlFor="featured-title">Featured title</label>
                  <input id="featured-title" value={featuredTitle} onChange={(event) => setFeaturedTitle(event.target.value)} className="w-full rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none placeholder:text-white/30 focus:border-blue-300/50" placeholder="Enter a title" />
                </div>
                <div className="space-y-2">
                  <label className="text-[11px] font-medium text-white/55" htmlFor="featured-description">Description</label>
                  <textarea id="featured-description" value={featuredDescription} onChange={(event) => setFeaturedDescription(event.target.value)} rows={3} className="w-full resize-y rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white outline-none placeholder:text-white/30 focus:border-blue-300/50" placeholder="Add a short description" />
                </div>
                <div className="space-y-3">
                  <div><p className="text-[11px] font-medium text-white/55">Featured image source</p><p className="mt-1 text-[10px] text-white/35">Upload a new image or choose a memory already in Yearbuk.</p></div>
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-white/10 bg-black/15 p-1">
                    <button type="button" onClick={() => setFeaturedSource("upload")} className={"rounded-md px-2 py-2 text-[11px] font-medium transition " + (featuredSource === "upload" ? "bg-white/15 text-white" : "text-white/45 hover:text-white")}>Upload image</button>
                    <button type="button" onClick={() => setFeaturedSource("memory")} className={"rounded-md px-2 py-2 text-[11px] font-medium transition " + (featuredSource === "memory" ? "bg-white/15 text-white" : "text-white/45 hover:text-white")}>Choose memory</button>
                  </div>
                  {featuredSource === "upload" ? (
                    <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/20 bg-black/10 p-4 text-center transition hover:border-blue-200/50 hover:bg-white/[0.04]">
                      <Image className="h-6 w-6 text-blue-200/70" />
                      <span className="mt-2 text-xs font-medium text-white/75">{featuredImage ? "Choose a different image" : "Choose an image to upload"}</span>
                      <span className="mt-1 text-[10px] text-white/35">Image preview appears on the yearbook</span>
                      <input type="file" accept="image/*" className="sr-only" onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => { if (typeof reader.result === "string") { setFeaturedImage(reader.result); setSelectedMemory(""); } };
                        reader.readAsDataURL(file);
                      }} />
                    </label>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[10px] text-white/40">Sample memories for layout preview. Connecting your organization memory library comes next.</p>
                      {sampleMemories.map((memory) => (
                        <button key={memory.id} type="button" onClick={() => { setSelectedMemory(memory.id); setFeaturedImage(""); }} className={"flex w-full items-center gap-3 rounded-lg border p-2 text-left transition " + (selectedMemory === memory.id ? "border-blue-300/50 bg-blue-500/10" : "border-white/10 bg-black/10 hover:bg-white/[0.04]")}>
                          <span className="h-10 w-12 shrink-0 rounded-md" style={{ background: memory.background }} />
                          <span className="min-w-0 flex-1"><span className="block text-xs font-medium text-white/80">{memory.title}</span><span className="mt-0.5 block text-[10px] text-white/40">{memory.date}</span></span>
                          {selectedMemory === memory.id && <span className="text-[10px] text-blue-200">Selected</span>}
                        </button>
                      ))}
                    </div>
                  )}
                  {(featuredImage || activeMemory) && <button type="button" onClick={() => { setFeaturedImage(""); setSelectedMemory(""); }} className="text-[10px] text-white/45 underline underline-offset-4 hover:text-white/80">Remove featured image</button>}
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2"><label className="text-[11px] font-medium text-white/55">Section title</label><div className="rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white/35">Editable title placeholder</div></div>
                <div className="space-y-2"><label className="text-[11px] font-medium text-white/55">Description</label><div className="min-h-20 rounded-lg border border-white/10 bg-black/15 px-3 py-2.5 text-xs text-white/35">Description placeholder</div></div>
                <div className="space-y-2"><label className="text-[11px] font-medium text-white/55">Media</label><div className="flex min-h-24 flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-black/10 text-center"><Image className="h-5 w-5 text-white/30" /><span className="mt-2 text-xs text-white/40">Image or media settings</span></div></div>
              </>
            )}
            <div className="rounded-xl border border-white/10 bg-black/10 p-3"><div className="flex items-center gap-2 text-xs font-medium text-white/65"><Eye className="h-3.5 w-3.5" /> Visibility</div><p className="mt-1 text-[11px] text-white/35">Visibility controls will be added later.</p></div>
            <div className="rounded-xl border border-dashed border-white/15 p-3"><p className="text-xs font-medium text-white/55">More properties</p><p className="mt-1 text-[11px] text-white/35">Layout, styling, access, and behavior settings will live here.</p></div>
          </div>
        </aside>
      </div>
      <div className="mx-auto max-w-[1700px] px-4 pb-6"><div className="flex items-center gap-2 text-[11px] text-white/35"><Sparkles className="h-3.5 w-3.5" /> Featured image selection and text preview are interactive locally. Saving, publishing, and connecting the real memory library come next.</div></div>
    </div>
  );
}
