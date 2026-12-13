import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, Search, Grid3X3, List, Settings, ShoppingCart, Lock } from "lucide-react";
import { YearbookConfigDialog } from "@/components/YearbookConfigDialog";
import type { User, School } from "@shared/schema";
import { CURRENT_YEAR, SCHOOL_YEAR_PRICE, BETA_VERSION } from "@shared/constants";
import { useCurrency } from "@/contexts/CurrencyContext";
import { useToast } from "@/hooks/use-toast";

export default function SchoolYearbooks({ schoolId: activeSchoolId }: { schoolId?: string }) {
  const [, setLocation] = useLocation();
  const [user, setUser] = useState<User | null>(null);
  const [yearSearchTerm, setYearSearchTerm] = useState("");
  const [yearViewMode, setYearViewMode] = useState<'grid' | 'list'>('grid');
  const [showPurchaseOverlay, setShowPurchaseOverlay] = useState(false);
  const [selectedYearForPurchase, setSelectedYearForPurchase] = useState<string>("");
  const [selectedEducationLevel, setSelectedEducationLevel] = useState<"primary" | "secondary">("secondary");
  const { convertPrice, formatPrice } = useCurrency();
  const { toast } = useToast();

  useEffect(() => {
    const userData = localStorage.getItem("user");
    if (userData) {
      setUser(JSON.parse(userData));
    }
  }, []);

  const currentYear = CURRENT_YEAR;

  const { data: priceConfig } = useQuery<{ schoolYearPrice: number; viewerYearPrice: number; badgeSlotPrice: number }>({
    queryKey: ["/api/config/prices"],
  });

  const { data: school } = useQuery<School>({
    queryKey: ["/api/schools", activeSchoolId || user?.schoolId || user?.id],
    enabled: !!(activeSchoolId || user?.schoolId || user?.id),
    queryFn: async () => {
      const lookupId = activeSchoolId || user?.schoolId || user?.id;
      if (!lookupId) throw new Error("No organization");
      const res = await fetch(`/api/schools/${lookupId}`);
      if (!res.ok) throw new Error("Failed to fetch school");
      return res.json();
    },
  });

  const enabledEducationLevels: Array<"primary" | "secondary"> =
    Array.isArray(school?.educationLevels) && school.educationLevels.length
      ? school.educationLevels
      : ["secondary"];

  useEffect(() => {
    if (!enabledEducationLevels.includes(selectedEducationLevel)) {
      setSelectedEducationLevel(enabledEducationLevels[0] || "secondary");
    }
  }, [school?.id, school?.educationLevels?.join(","), selectedEducationLevel]);

  const { data: purchasedYears = [], isLoading: isPurchaseDataLoading } = useQuery({
    queryKey: ["/api/year-purchases", school?.id],
    enabled: !!school,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      if (!user?.id) return [];
      const res = await fetch(`/api/year-purchases/school/${school?.id}`);
      if (!res.ok) return [];
      return res.json();
    },
  });

  const { data: schoolYearbooks = [] } = useQuery({
    queryKey: ["/api/yearbooks-all", school?.id],
    enabled: !!school,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      if (!school?.id) return [];
      const res = await fetch(`/api/yearbooks/${school.id}/all`);
      if (!res.ok) return [];
      return res.json();
    },
  });

  const mockYears = !school || isPurchaseDataLoading ? [] : (() => {
    const schoolFoundingYear = school?.yearFounded;
    const startYear = (schoolFoundingYear && schoolFoundingYear < 1980) ? 1980 : (schoolFoundingYear || 1980);
    const endYear = currentYear;
    
    return Array.from({ length: endYear - startYear + 1 }, (_, i) => {
      const year = endYear - i;
      
      if (year < startYear || year > endYear) return null;
    
      // An existing yearbook record is enough to manage that year, even if its purchase row is missing.
      const yearPurchase = purchasedYears.find((p: any) =>
        Number(p.year) === Number(year) && (p.educationLevel || "secondary") === selectedEducationLevel
      );
      
      const yearbook = schoolYearbooks.find((yb: any) =>
        Number(yb.year) === Number(year) && (yb.educationLevel || "secondary") === selectedEducationLevel
      );
      const hasYearbookRecord = !!yearbook;
      const purchased = !!yearPurchase?.purchased || hasYearbookRecord;
      const isFree = yearbook?.isFree || false;
      const priceExplicitlySet = yearbook?.price != null;
      const yearbookPrice = yearbook?.price ?? (priceConfig?.schoolYearPrice ?? SCHOOL_YEAR_PRICE);
      
      const status = purchased
        ? (yearbook?.isPublished ? "Published" : "Not Published")
        : "Available";
      
      return { 
        year: year.toString(), 
        purchased, 
        status, 
        price: yearbookPrice,
        priceExplicitlySet,
        isFree,
        hasYearbookRecord,
        yearbookId: yearbook?.id,
        pageCount: yearbook?.pageCount ?? 0
      };
    }).filter(Boolean);
  })();

  const filteredYears = mockYears.filter((year: any) => 
    year && year.year.includes(yearSearchTerm)
  );

  const handleBuyYear = (year: string) => {
    setSelectedYearForPurchase(year);
    setShowPurchaseOverlay(true);
  };

  const handleManageYear = (year: string, yearbookId?: string) => {
    const query = new URLSearchParams({ school: school?.id || "" });
    if (yearbookId) query.set("yearbook", yearbookId);
    setLocation(`/yearbook-manage/${year}?${query.toString()}`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <h2 className="text-xl sm:text-2xl font-bold text-white">Year Management</h2>
      </div>

      {enabledEducationLevels.length > 1 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Education level">
          {enabledEducationLevels.map((level) => (
            <Button
              key={level}
              type="button"
              size="sm"
              variant={selectedEducationLevel === level ? "default" : "outline"}
              onClick={() => setSelectedEducationLevel(level)}
              aria-pressed={selectedEducationLevel === level}
              data-testid={`button-education-level-${level}`}
            >
              {level === "primary" ? "Primary" : "Secondary"}
            </Button>
          ))}
        </div>
      )}

      <div className="mb-6">
        <div className="relative max-w-md">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-white/60 h-4 w-4" />
          <Input
            type="text"
            placeholder="Search years"
            value={yearSearchTerm}
            onChange={(e) => setYearSearchTerm(e.target.value)}
            className="pl-10 pr-4 py-2 w-full bg-white/10 backdrop-blur-lg border border-white/20 text-white placeholder:text-white/60"
            data-testid="input-search-years"
          />
        </div>
      </div>

      <Card className="bg-white/10 backdrop-blur-lg border border-white/20">
        <CardHeader>
          <CardTitle className="flex items-center justify-between text-white">
            <span>Available Years</span>
            <div className="flex min-w-0 flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-4">
              <span className="text-[9px] sm:text-xs text-blue-200">{filteredYears.length} years available</span>
              <div className="flex items-center bg-white/10 backdrop-blur-lg border border-white/20 rounded-lg p-1">
                <button
                  onClick={() => setYearViewMode('grid')}
                  className={`p-1.5 rounded ${yearViewMode === 'grid' ? 'bg-white/30 shadow-sm text-blue-300' : 'text-white/70 hover:text-white'}`}
                  title="Grid View"
                  data-testid="button-grid-view"
                >
                  <Grid3X3 className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setYearViewMode('list')}
                  className={`p-1.5 rounded ${yearViewMode === 'list' ? 'bg-white/30 shadow-sm text-blue-300' : 'text-white/70 hover:text-white'}`}
                  title="List View"
                  data-testid="button-list-view"
                >
                  <List className="h-4 w-4" />
                </button>
              </div>
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isPurchaseDataLoading ? (
            <div className="flex items-center justify-center py-12">
              <div className="flex min-w-0 flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
                <Loader2 className="h-6 w-6 animate-spin text-white" />
                <span className="text-white">Loading purchase status...</span>
              </div>
            </div>
          ) : yearViewMode === 'grid' ? (
            <div className="grid grid-cols-3 sm:grid-cols-3 lg:grid-cols-4 gap-1.5 sm:gap-3">
              {filteredYears.map((year: any) => year && (
                <div key={`year-${year.year}`} className="bg-white/5 backdrop-blur border border-white/20 rounded-lg p-1.5 sm:p-3 space-y-1.5 sm:space-y-2.5 min-w-0 overflow-hidden">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs sm:text-base font-semibold text-white">{year.year}</h3>
                    <span className={`px-1 sm:px-1.5 py-0.5 text-[8px] sm:text-[11px] rounded-full whitespace-normal break-words max-w-full ${
                      year.status === "Published"
                         ? "bg-green-100 text-green-800"
                         : year.status === "Not Published"
                         ? "bg-amber-100 text-amber-800"
                         : "bg-gray-100 text-gray-800"
                    }`}>
                      {year.status}
                    </span>
                  </div>

                  {year.purchased && (
                     <>
                       <div className="text-[10px] sm:text-sm text-blue-200">
                         Price: <span className="font-semibold">{year.priceExplicitlySet ? formatPrice(convertPrice(year.price)) : 'Not set'}</span>
                         {year.isFree && <span className="ml-1 text-green-400">(free)</span>}
                       </div>
                       <div className="text-[10px] sm:text-sm text-blue-200">
                         Number of pages: <span className="font-semibold">{year.pageCount}</span>
                       </div>
                     </>
                   )}

                  <div className="flex min-w-0 space-x-2">
                    {isPurchaseDataLoading ? (
                      <Button 
                        className="w-full min-w-0 text-white border-gray-400 bg-gray-600/20"
                        size="sm" 
                        variant="outline" 
                        disabled
                        data-testid={`button-loading-year-${year.year}`}
                      >
                        <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                        Loading...
                      </Button>
                    ) : year.hasYearbookRecord ? (
                      <Button 
                        size="sm" 
                        variant="outline" 
                        onClick={() => handleManageYear(year.year, year.yearbookId)}
                        className="h-6 sm:h-8 min-w-0 w-full px-1 sm:px-2 text-[9px] sm:text-xs flex-1 text-white border-blue-400 bg-blue-600/20 hover:bg-blue-600/30 transition-colors hover:text-white"
                        data-testid={`button-manage-year-${year.year}`}
                      >
                        <Settings className="h-3 w-3 sm:h-3.5 sm:w-3.5 mr-0.5 sm:mr-1 text-white" />
                        Manage
                      </Button>
                    ) : (
                      <div className="w-full min-w-0 space-y-2">
                        {!BETA_VERSION && !year.purchased && (
                          <p className="text-xs text-blue-200">Upload, manage, and sell your yearbooks here</p>
                        )}
                        <Button size="sm" 
                        variant="outline"
                        onClick={() => handleBuyYear(year.year)}
                        className={`h-7 sm:h-9 px-1 sm:px-3 text-[10px] sm:text-sm flex-1 text-white transition-colors hover:text-white ${BETA_VERSION ? 'border-purple-400 bg-purple-600/20 hover:bg-purple-600/30' : 'border-green-400 bg-green-600/20 hover:bg-green-600/30'}`}
                        data-testid={`button-buy-year-${year.year}`}
                      >
                        {BETA_VERSION ? (
                          <><Lock className="h-3 w-3 sm:h-4 sm:w-4 mr-0.5 sm:mr-1" />Unlock</>
                        ) : (
                          <><ShoppingCart className="h-4 w-4 mr-1" />Buy {formatPrice(convertPrice(year.price))}</>
                        )}
                      </Button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex w-full min-w-0 flex-col gap-1.5 sm:gap-2.5">
              {filteredYears.map((year: any) => year && (
                <div key={`year-${year.year}`} className="flex w-full min-w-0 flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3 overflow-hidden p-1.5 sm:p-3 bg-white/5 backdrop-blur border border-white/20 rounded-lg hover:bg-white/10 transition-colors">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-4 min-w-0">
                    <div className="flex-shrink-0">
                      <span className="text-sm sm:text-xl font-bold text-white">{year.year}</span>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 min-w-0">
                      <span className={`max-w-full whitespace-normal break-words px-1.5 sm:px-2 py-0.5 sm:py-1 text-[9px] sm:text-xs rounded-full font-medium w-fit ${
                        year.status === "Published"
                           ? "bg-green-100 text-green-800"
                           : year.status === "Not Published"
                           ? "bg-amber-100 text-amber-800"
                           : "bg-gray-100 text-gray-800"
                      }`}>
                        {year.status}
                      </span>
                      {year.purchased && (
                         <>
                           <span className="text-[10px] sm:text-sm text-blue-200">
                             {year.priceExplicitlySet ? formatPrice(convertPrice(year.price)) : 'Not set'}
                             {year.isFree && <span className="ml-1 text-green-400">(free)</span>}
                           </span>
                           <span className="text-[10px] sm:text-sm text-blue-200">
                             Number of pages: <span className="font-semibold">{year.pageCount}</span>
                           </span>
                         </>
                       )}
                    </div>
                  </div>
                  <div className="w-full min-w-0 sm:w-auto sm:flex-shrink-0">
                    {isPurchaseDataLoading ? (
                      <Button 
                        className="w-full min-w-0 text-white border-gray-400 bg-gray-600/20 sm:w-auto"
                        size="sm" 
                        variant="outline" 
                        disabled
                        data-testid={`button-loading-year-${year.year}`}
                      >
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Loading...
                      </Button>
                    ) : year.hasYearbookRecord ? (
                      <Button 
                         className="w-full min-w-0 text-white border-blue-400 bg-blue-600/20 hover:bg-blue-600/30 transition-colors hover:text-white sm:w-auto"
                        size="sm" 
                        variant="outline" 
                        onClick={() => handleManageYear(year.year, year.yearbookId)}
                        data-testid={`button-manage-year-${year.year}`}
                      >
                        <Settings className="h-4 w-4 mr-2" />
                        Manage
                      </Button>
                    ) : (
                      <div className="w-full space-y-2">
                        {!BETA_VERSION && !year.purchased && (
                          <p className="text-xs text-blue-200">Upload, manage, and sell your yearbooks here</p>
                        )}
                        <Button variant="outline"
                        className={`w-full min-w-0 text-white transition-colors hover:text-white sm:w-auto ${BETA_VERSION ? 'border-purple-400 bg-purple-600/20 hover:bg-purple-600/30' : 'border-green-400 bg-green-600/20 hover:bg-green-600/30'}`}
                        size="sm" 
                        onClick={() => handleBuyYear(year.year)}
                        data-testid={`button-buy-year-${year.year}`}
                      >
                        {BETA_VERSION ? (
                          <><Lock className="h-4 w-4 mr-2" />Unlock</>
                        ) : (
                          <><ShoppingCart className="h-4 w-4 mr-2" />Buy {formatPrice(convertPrice(year.price))}</>
                        )}
                      </Button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {filteredYears.length === 0 && yearSearchTerm && (
            <div className="text-center py-8">
              <p className="text-white/70">No years found matching "{yearSearchTerm}"</p>
            </div>
          )}
        </CardContent>
      </Card>

      {showPurchaseOverlay && selectedYearForPurchase && user && school && (
        <YearbookConfigDialog
          isOpen={showPurchaseOverlay}
          onClose={() => setShowPurchaseOverlay(false)}
          year={selectedYearForPurchase}
          price={mockYears.find((y: any) => y && y.year === selectedYearForPurchase)?.price || 14.99}
          schoolId={school.id}
          userId={user.id}
          isFree={mockYears.find((y: any) => y && y.year === selectedYearForPurchase)?.isFree || false}
          educationLevel={selectedEducationLevel}
          alreadyPurchased={purchasedYears.some((purchase: any) => Number(purchase.year) === Number(selectedYearForPurchase) && (purchase.educationLevel || "secondary") === selectedEducationLevel && purchase.purchased)}
        />
      )}
    </div>
  );
}
