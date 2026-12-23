import { useState, useMemo, useRef, useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Building2, Clock3, Search, Trash2, UserRound, X } from "lucide-react";
import type { School } from "@shared/schema";

const MIN_SEARCH_LENGTH = 2;

interface RecentSearch {
  kind: "school" | "user";
  id: string;
  username: string;
  label: string;
  profileImage: string | null;
}

const startsWithSearchTerm = (value: string | null | undefined, term: string) =>
  value?.toLowerCase().split(/\s+/).some(word => word.startsWith(term)) ?? false;

const normalizeImageUrl = (imageUrl: string) =>
  /^(?:https?:|data:|blob:)/i.test(imageUrl) || imageUrl.startsWith("/")
    ? imageUrl
    : `/${imageUrl}`;

interface SearchUser {
  id: string;
  username: string;
  fullName: string;
  profileImage: string | null;
  userType: string;
}

type ResultItem =
  | { kind: "school"; school: School }
  | { kind: "user"; user: SearchUser }
  | { kind: "organization"; organization: { id: string; slug: string; name: string; organizationType: string; logo: string | null } };

interface AdvancedSearchProps {
  schools: School[];
  onSchoolClick?: (schoolUsername: string) => void;
  onUserClick?: (username: string) => void;
  onSchoolSelect?: (schoolId: string) => void;
  selectedSchool?: string;
  isAuthenticated?: boolean;
  organizationMode?: boolean;
  onOrganizationClick?: (organization: { id: string; slug: string; name: string }) => void;
  persistenceKey?: string;
}

function readAdvancedSearchProgress(key?: string): { searchTerm?: string; isExpanded?: boolean } {
  if (!key) return {};
  try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; }
}

export default function AdvancedSearch({ schools, onSchoolClick, onUserClick, onSchoolSelect, selectedSchool, isAuthenticated, organizationMode = false, onOrganizationClick, persistenceKey }: AdvancedSearchProps) {
  const [searchTerm, setSearchTerm] = useState(() => readAdvancedSearchProgress(persistenceKey).searchTerm || "");
  const [isExpanded, setIsExpanded] = useState(() => readAdvancedSearchProgress(persistenceKey).isExpanded ?? false);
  const [userResults, setUserResults] = useState<SearchUser[]>([]);
  const [organizationResults, setOrganizationResults] = useState<Array<{ id: string; slug: string; name: string; organizationType: string; logo: string | null }>>([]);
  const { data: recentSearches = [] } = useQuery<RecentSearch[]>({
    queryKey: ["/api/search/recent"],
    enabled: !!isAuthenticated,
    staleTime: 30_000,
  });
  const saveRecentSearchMutation = useMutation({
    mutationFn: async (recentSearch: RecentSearch) => {
      await apiRequest("POST", "/api/search/recent", recentSearch);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/search/recent"] });
    },
  });
  const clearRecentSearchesMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", "/api/search/recent");
    },
    onSuccess: () => {
      queryClient.setQueryData<RecentSearch[]>(["/api/search/recent"], []);
    },
  });
  const searchInputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!persistenceKey || organizationMode) return;
    try { localStorage.setItem(persistenceKey, JSON.stringify({ searchTerm, isExpanded })); } catch {}
  }, [persistenceKey, organizationMode, searchTerm, isExpanded]);

  const selectedSchoolData = schools.find(s => s.id === selectedSchool);

  useEffect(() => {
    if (!selectedSchoolData && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [selectedSchoolData]);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const controller = new AbortController();
    const normalizedSearchTerm = searchTerm.trim().toLowerCase();

    if (normalizedSearchTerm.length < MIN_SEARCH_LENGTH) {
      setUserResults([]);
      setOrganizationResults([]);
      return () => controller.abort();
    }

    debounceRef.current = setTimeout(async () => {
      try {
        const sessionUser = organizationMode
          ? (() => {
              try { return JSON.parse(localStorage.getItem("user") || "{}"); }
              catch { return {}; }
            })()
          : null;

        const requests: Promise<Response>[] = [
          fetch(`/api/users/search?q=${encodeURIComponent(normalizedSearchTerm)}`, {
            signal: controller.signal,
          }),
        ];

        if (organizationMode) {
          requests.push(fetch(
            `/api/organizations/search?q=${encodeURIComponent(normalizedSearchTerm)}`,
            {
              headers: { Authorization: `Bearer ${sessionUser?.id || ""}` },
              signal: controller.signal,
            }
          ));
        }

        // User and organization search are independent; don't make the second
        // request wait for the first network response.
        const responses = await Promise.all(requests);
        const usersResponse = responses[0];
        const nextUsers: SearchUser[] = usersResponse.ok
          ? await usersResponse.json()
          : [];
        const nextOrganizations = organizationMode && responses[1]?.ok
          ? await responses[1].json()
          : [];

        if (controller.signal.aborted) return;
        setUserResults(nextUsers.filter(user => user.userType === "viewer" || user.userType === "user"));
        setOrganizationResults(nextOrganizations);
      } catch (error) {
        if (controller.signal.aborted) return;
        setUserResults([]);
        setOrganizationResults([]);
      }
    }, 300);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      controller.abort();
    };
  }, [searchTerm, organizationMode]);

  const filteredSchools = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (organizationMode || term.length < MIN_SEARCH_LENGTH) return [];
    return schools.filter(s =>
      startsWithSearchTerm(s.name, term) ||
      startsWithSearchTerm(s.username, term) ||
      startsWithSearchTerm(s.city, term) ||
      startsWithSearchTerm(s.state, term)
    ).slice(0, 6);
  }, [schools, searchTerm, organizationMode]);

  const results = useMemo((): ResultItem[] => {
    const items: ResultItem[] = organizationMode ? organizationResults.map(organization => ({ kind: "organization", organization })) : filteredSchools.map(s => ({ kind: "school", school: s }));
    for (const u of userResults) {
      if (!filteredSchools.some(s => s.username === u.username)) {
        items.push({ kind: "user", user: u });
      }
    }
    return items.slice(0, 8);
  }, [filteredSchools, userResults, organizationMode, organizationResults]);

  const saveAndOpenRecentSearch = async (recentSearch: RecentSearch, openSearch: () => void) => {
    try {
      await saveRecentSearchMutation.mutateAsync(recentSearch);
    } catch (error) {
      console.error("Failed to save recent search:", error);
    }
    openSearch();
  };

  const handleRecentSearchClick = (recentSearch: RecentSearch) => {
    saveAndOpenRecentSearch(recentSearch, () => {
      if (recentSearch.kind === "school") {
        onSchoolClick?.(recentSearch.username);
      } else {
        onUserClick?.(recentSearch.username);
      }
    });
  };

  const handleClearRecentSearches = () => {
    clearRecentSearchesMutation.mutate();
  };

  const handleClearSelection = () => {
    if (onSchoolSelect) onSchoolSelect("");
    setSearchTerm("");
    setIsExpanded(false);
  };

  const handleClearSearch = () => {
    setSearchTerm("");
    setIsExpanded(false);
    setUserResults([]);
    setOrganizationResults([]);
  };

  return (
    <div className="w-full space-y-4">
      {/* Selected School Display */}
      {selectedSchoolData && (
        <Card className="bg-primary/5 border-primary/20">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full flex items-center justify-center overflow-hidden bg-slate-950/40 border border-white/15">
                  {selectedSchoolData.logo ? (
                    <img
                      src={selectedSchoolData.logo.startsWith('/') ? selectedSchoolData.logo : `/${selectedSchoolData.logo}`}
                      alt={selectedSchoolData.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-sm font-bold text-white">{selectedSchoolData.name.charAt(0)}</span>
                  )}
                </div>
                <div>
                  <p className="font-semibold text-white" data-testid="text-selected-school-name">{selectedSchoolData.name}</p>
                  <p className="text-xs text-white/50">@{selectedSchoolData.username}</p>
                </div>
              </div>
              <button onClick={handleClearSelection} className="text-white/40 hover:text-white/70 transition-colors p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Search Interface */}
      {!selectedSchoolData && (
        <div className="space-y-3">
          {/* Search Input */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-white/50 w-4 h-4" />
            <Input
              ref={searchInputRef}
              placeholder="Search by name or username..."
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setIsExpanded(true); }}
              onFocus={() => setIsExpanded(true)}
              className="pl-10 pr-9 h-12 text-base bg-white/10 backdrop-blur-lg border border-white/20 shadow-2xl text-white placeholder:text-white/50"
              data-testid="input-school-search"
            />
            {searchTerm && (
              <button
                onClick={handleClearSearch}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white/70 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Results */}
          {isExpanded && (
            <Card className="bg-slate-950/40 border border-white/15 rounded-xl shadow-none">
              <CardContent className="p-0">
                {searchTerm.trim().length === 0 && !!isAuthenticated && !organizationMode ? (
                  <div>
                    <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
                      <div className="flex items-center gap-2 text-sm font-semibold text-white">
                        <Clock3 className="w-4 h-4 text-blue-200" />
                        Recent searches
                      </div>
                      <button
                        type="button"
                        onClick={handleClearRecentSearches}
                        disabled={clearRecentSearchesMutation.isPending}
                        className="flex items-center gap-1 text-xs text-white/50 hover:text-white/80 transition-colors disabled:opacity-50"
                        data-testid="button-clear-recent-searches"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear
                      </button>
                    </div>
                    {recentSearches.length === 0 && (
                      <div className="p-8 text-center text-white/50">
                        <Clock3 className="w-8 h-8 mx-auto mb-3 opacity-40" />
                        <p>No recent searches yet</p>
                        <p className="text-sm mt-1 text-white/30">Select a school or viewer to see it here</p>
                      </div>
                    )}
                    {recentSearches.map((recentSearch, index) => {
                      // School logos can change after a search was saved. Prefer the
                      // current school record over the cached image URL in recent searches.
                      const currentSchoolLogo = recentSearch.kind === "school"
                        ? schools.find(school => school.id === recentSearch.id)?.logo
                        : null;
                      const recentSearchImage = currentSchoolLogo || recentSearch.profileImage;

                      return (
                      <button
                        key={`recent-${recentSearch.kind}-${recentSearch.username}`}
                        type="button"
                        onClick={() => handleRecentSearchClick(recentSearch)}
                        className={`w-full p-4 text-left text-white hover:bg-white/10 transition-colors flex items-center gap-3 rounded-xl ${index < recentSearches.length - 1 ? "border-b border-white/10" : ""}`}
                        data-testid={`button-recent-search-${recentSearch.kind}-${recentSearch.username}`}
                      >
                        <div className={`w-10 h-10 rounded-full flex-shrink-0 flex items-center justify-center overflow-hidden bg-slate-950/40 border border-white/15 ${recentSearch.kind === "school" ? "rounded-lg" : ""}`}>
                          {recentSearchImage ? (
                            <img
                              src={normalizeImageUrl(recentSearchImage)}
                              alt={recentSearch.label}
                              className="w-full h-full object-cover"
                              onError={(event) => {
                                event.currentTarget.style.display = "none";
                              }}
                            />
                          ) : (
                            <span className="text-sm font-bold text-white">{recentSearch.label.charAt(0).toUpperCase()}</span>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-white truncate">{recentSearch.label}</p>
                          <p className="text-xs text-white/50">@{recentSearch.username}</p>
                        </div>
                        <span
                          className="flex h-8 w-8 flex-shrink-0 items-center justify-center text-white/65"
                          aria-label={recentSearch.kind === "school" ? "School" : "Viewer"}
                          title={recentSearch.kind === "school" ? "School" : "Viewer"}
                        >
                          {recentSearch.kind === "school" ? (
                            <Building2 className="h-5 w-5" />
                          ) : (
                            <UserRound className="h-5 w-5" />
                          )}
                        </span>
                      </button>
                      );
                    })}
                  </div>
                ) : results.length > 0 ? (
                  <div>
                    {results.map((item, index) => {
                      const isLast = index === results.length - 1;
                      if (item.kind === "organization") {
                        const organization = item.organization;
                        return <button key={`organization-${organization.id}`} type="button" onClick={() => onOrganizationClick?.({ id: organization.id, slug: organization.slug, name: organization.name })} className={`w-full p-4 text-left text-white hover:bg-white/10 transition-colors flex items-center gap-3 rounded-xl ${!isLast ? "border-b border-white/10" : ""}`}><div className="h-10 w-10 flex-shrink-0 overflow-hidden rounded-xl border border-white/20 bg-white/10 flex items-center justify-center">{organization.logo ? <img src={normalizeImageUrl(organization.logo)} alt="" className="h-full w-full object-cover" /> : <span className="font-bold text-white">{organization.name.charAt(0)}</span>}</div><div className="min-w-0 flex-1"><p className="truncate font-medium text-white">{organization.name}</p><p className="truncate text-xs text-white/50">{organization.organizationType.replace(/_/g, " ")}</p></div><span className="rounded-full border border-blue-400/30 bg-blue-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase text-blue-200">Organization</span></button>;
                      }
                      if (item.kind === "school") {
                        const s = item.school;
                        return (
                          <button
                            key={`school-${s.id}`}
                            onClick={() => saveAndOpenRecentSearch({
                              kind: "school",
                              id: String(s.id),
                              username: s.username,
                              label: s.name,
                              profileImage: s.logo,
                            }, () => onSchoolClick?.(s.username))}
                            className={`w-full p-4 text-left text-white hover:bg-white/10 transition-colors flex items-center gap-3 rounded-xl ${!isLast ? "border-b border-white/10" : ""}`}
                            data-testid={`button-school-option-${s.id}`}
                          >
                            <div className="w-10 h-10 rounded-full flex-shrink-0 flex items-center justify-center overflow-hidden bg-slate-950/40 border border-white/15">
                              {s.logo ? (
                                <img
                                  src={s.logo.startsWith('http') ? s.logo : (s.logo.startsWith('/') ? s.logo : `/${s.logo}`)}
                                  alt={s.name}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-sm font-bold text-white">{s.name.charAt(0)}</span>
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="font-medium text-white truncate">{s.name}</p>
                              <p className="text-xs text-white/50">@{s.username}</p>
                            </div>
                            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center text-white/65" aria-label="School" title="School">
                              <Building2 className="h-5 w-5" />
                            </span>
                          </button>
                        );
                      } else {
                        const u = item.user;
                        return (
                          <button
                            key={`user-${u.id}`}
                            onClick={() => saveAndOpenRecentSearch({
                              kind: "user",
                              id: String(u.id),
                              username: u.username,
                              label: u.fullName || u.username,
                              profileImage: u.profileImage,
                            }, () => onUserClick?.(u.username))}
                            className={`w-full p-4 text-left text-white hover:bg-white/10 transition-colors flex items-center gap-3 rounded-xl ${!isLast ? "border-b border-white/10" : ""}`}
                            data-testid={`button-user-option-${u.id}`}
                          >
                            <div className="w-10 h-10 rounded-full flex-shrink-0 flex items-center justify-center overflow-hidden bg-slate-950/40 border border-white/15">
                              {u.profileImage ? (
                                <img
                                  src={normalizeImageUrl(u.profileImage)}
                                  alt={u.fullName}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-sm font-bold text-white">{(u.fullName || u.username).charAt(0).toUpperCase()}</span>
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="font-medium text-white truncate">{u.fullName || u.username}</p>
                              <p className="text-xs text-white/50">@{u.username}</p>
                            </div>
                            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center text-white/65" aria-label={organizationMode ? "User" : "Viewer"} title={organizationMode ? "User" : "Viewer"}>
                              <UserRound className="h-5 w-5" />
                            </span>
                          </button>
                        );
                      }
                    })}
                  </div>
                ) : (
                  <div className="p-8 text-center text-white/50">
                    <Search className="w-8 h-8 mx-auto mb-3 opacity-40" />
                    {searchTerm.trim().length >= MIN_SEARCH_LENGTH ? (
                      <>
                        <p>No results for &ldquo;{searchTerm}&rdquo;</p>
                        <p className="text-sm mt-1 text-white/30">Try a different name or username</p>
                      </>
                    ) : (
                      <p>Start typing to search</p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
