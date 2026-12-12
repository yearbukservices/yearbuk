import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Bell, Menu, ShoppingCart, Settings, Home, LogOut, X, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import logoImage from "@assets/tab_logo_good.png";
import type { Notification, User } from "@shared/schema";


function SwipeToDeleteNotification({ children, onDelete }: { children: React.ReactNode; onDelete: () => void }) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startX = useRef<number | null>(null);
  const startY = useRef<number | null>(null);
  const currentOffset = useRef(0);
  const horizontalSwipe = useRef(false);
  const suppressClick = useRef(false);

  const beginSwipe = (x: number, y: number) => {
    startX.current = x;
    startY.current = y;
    currentOffset.current = 0;
    horizontalSwipe.current = false;
  };
  const moveSwipe = (x: number, y: number, preventDefault?: () => void) => {
    if (startX.current === null || startY.current === null) return;
    const dx = x - startX.current;
    const dy = y - startY.current;
    if (!horizontalSwipe.current) {
      if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy)) return;
      horizontalSwipe.current = true;
      setDragging(true);
    }
    preventDefault?.();
    currentOffset.current = Math.max(-120, Math.min(120, dx));
    setOffset(currentOffset.current);
  };
  const finishSwipe = () => {
    if (startX.current === null) return;
    const shouldDelete = horizontalSwipe.current && Math.abs(currentOffset.current) >= 70;
    startX.current = null;
    startY.current = null;
    horizontalSwipe.current = false;
    setDragging(false);
    if (shouldDelete) {
      suppressClick.current = true;
      setOffset(currentOffset.current < 0 ? -120 : 120);
      onDelete();
      window.setTimeout(() => { suppressClick.current = false; }, 350);
    } else {
      currentOffset.current = 0;
      setOffset(0);
    }
  };
  const cancelSwipe = () => {
    startX.current = null;
    startY.current = null;
    horizontalSwipe.current = false;
    currentOffset.current = 0;
    setDragging(false);
    setOffset(0);
  };
  return (
    <div className="relative overflow-hidden border-b border-white/20" style={{ touchAction: "pan-y" }}
      onTouchStart={(event) => beginSwipe(event.touches[0].clientX, event.touches[0].clientY)}
      onTouchMove={(event) => {
        if (!event.touches[0]) return;
        moveSwipe(event.touches[0].clientX, event.touches[0].clientY, () => { if (event.cancelable) event.preventDefault(); });
      }}
      onTouchEnd={finishSwipe} onTouchCancel={cancelSwipe}>
      <div className="absolute inset-0 flex items-center justify-between bg-red-600 px-5 text-white">
        <Trash2 className="h-5 w-5" /><Trash2 className="h-5 w-5" />
      </div>
      <div className="relative z-10" style={{ transform: `translateX(${offset}px)`, transition: dragging ? "none" : "transform 220ms ease-out", touchAction: "pan-y" }}
        onPointerDown={(event) => { if (event.pointerType === "touch") return; beginSwipe(event.clientX, event.clientY); event.currentTarget.setPointerCapture?.(event.pointerId); }}
        onPointerMove={(event) => { if (event.pointerType !== "touch") moveSwipe(event.clientX, event.clientY); }}
        onPointerUp={(event) => { if (event.pointerType !== "touch") finishSwipe(); }}
        onPointerCancel={(event) => { if (event.pointerType !== "touch") cancelSwipe(); }}
        onClickCapture={(event) => { if (suppressClick.current) { event.preventDefault(); event.stopPropagation(); } }}>
        {children}
      </div>
    </div>
  );
}

interface ViewerDashboardLayoutProps {
  children: React.ReactNode;
  user: User | null;
}

export function ViewerDashboardLayout({ children, user }: ViewerDashboardLayoutProps) {
  const [, setLocation] = useLocation();
  const [showNotifications, setShowNotifications] = useState(false);
  const [showHamburgerMenu, setShowHamburgerMenu] = useState(false);
  const notificationDropdownRef = useRef<HTMLDivElement | null>(null);

  const { data: notifications = [] } = useQuery<Notification[]>({
    queryKey: ["/api/notifications", user?.id],
    enabled: !!user,
    queryFn: async () => {
      if (!user?.id) return [];
      const res = await fetch(`/api/notifications/${user.id}`);
      if (!res.ok) throw new Error("Failed to fetch notifications");
      return res.json();
    },
    refetchInterval: 30000,
  });


  useEffect(() => {
    const dropdown = notificationDropdownRef.current;
    if (!showNotifications || !dropdown) return;
    let startY: number | null = null;
    const handleTouchStart = (event: TouchEvent) => { startY = event.touches[0]?.clientY ?? null; };
    const handleTouchMove = (event: TouchEvent) => {
      if (startY === null || !event.touches[0]) return;
      const deltaY = event.touches[0].clientY - startY;
      const target = event.target as HTMLElement | null;
      const area = target?.closest("[data-notification-scroll-area]") as HTMLElement | null;
      const canScroll = !!area && area.scrollHeight > area.clientHeight &&
        (deltaY < 0 ? area.scrollTop + area.clientHeight < area.scrollHeight - 1 : area.scrollTop > 0);
      if (Math.abs(deltaY) > 4 && !canScroll && event.cancelable) event.preventDefault();
    };
    const resetTouch = () => { startY = null; };
    dropdown.addEventListener("touchstart", handleTouchStart, { passive: true });
    dropdown.addEventListener("touchmove", handleTouchMove, { passive: false });
    dropdown.addEventListener("touchend", resetTouch, { passive: true });
    dropdown.addEventListener("touchcancel", resetTouch, { passive: true });
    return () => {
      dropdown.removeEventListener("touchstart", handleTouchStart);
      dropdown.removeEventListener("touchmove", handleTouchMove);
      dropdown.removeEventListener("touchend", resetTouch);
      dropdown.removeEventListener("touchcancel", resetTouch);
    };
  }, [showNotifications]);

  const deleteNotificationMutation = useMutation({
    mutationFn: async (notificationId: string) => {
      if (!user?.id) throw new Error("Not signed in");
      await apiRequest("DELETE", `/api/notifications/${user.id}/${notificationId}`);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/notifications", user?.id] }),
    onError: () => queryClient.invalidateQueries({ queryKey: ["/api/notifications", user?.id] }),
  });

  const unreadNotificationCount = notifications.filter(n => !n.isRead).length;

  const handleLogout = () => {
    localStorage.removeItem("user");
    window.dispatchEvent(new Event('userChanged'));
    setLocation("/home");
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (showHamburgerMenu) {
        const target = event.target as Element;
        if (!target.closest('[data-testid="button-hamburger-menu"]') && !target.closest('.hamburger-dropdown')) {
          setShowHamburgerMenu(false);
        }
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showHamburgerMenu]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-900 to-indigo-900 relative">
      {/* Header */}
      <div className="fixed top-0 left-0 right-0 bg-white/10 backdrop-blur-lg border-b border-white/20 shadow-2xl z-30">
        <div className="w-full max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 h-20 flex items-center justify-between">
          <button 
            onClick={() => setLocation("/")}
            className="flex items-center space-x-3 hover:opacity-80 transition-opacity"
            data-testid="link-logo"
          >
            <img src={logoImage} alt="Yearbuk Logo" className="h-12 w-auto" />
            <span className="text-2xl font-bold text-white">Yearbuk</span>
          </button>
          
          <div className="flex items-center space-x-4">
            <Button 
              variant="ghost" 
              size="sm" 
              className="relative text-white hover:bg-white/20"
              onClick={() => { setShowNotifications((open) => !open); setShowHamburgerMenu(false); }}
              data-testid="button-notifications"
            >
              <Bell className="h-5 w-5" />
              {unreadNotificationCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs rounded-full h-5 w-5 flex items-center justify-center">
                  {unreadNotificationCount}
                </span>
              )}
            </Button>
            
            <Button 
              variant="ghost" 
              size="sm" 
              className="text-white hover:bg-white/20"
              onClick={() => { setShowHamburgerMenu((open) => !open); setShowNotifications(false); }}
              data-testid="button-hamburger-menu"
            >
              <Menu className="h-5 w-5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Notifications Dropdown */}
      {showNotifications && createPortal(
        <div ref={notificationDropdownRef}
          className="notification-dropdown fixed top-20 right-4 w-96 max-w-[calc(100vw-2rem)] max-h-[calc(100vh-6rem)] flex flex-col overflow-hidden overscroll-contain bg-[#07152f] rounded-lg shadow-xl border border-white/20 z-[999999]">
          <div className="p-4 border-b border-white/20">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">Notifications</h3>
              <Button variant="ghost" size="sm" onClick={() => setShowNotifications(false)} data-testid="button-close-notifications">
                <X className="h-4 w-4 text-white hover:text-red-500" />
              </Button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-notification-scroll-area
            style={{ maxHeight: "min(24rem, calc(100vh - 9rem))", WebkitOverflowScrolling: "touch", overscrollBehaviorY: "contain", touchAction: "pan-y" }}>
            {notifications.length === 0 ? (
              <div className="p-4 text-center text-white/70">No notifications yet</div>
            ) : notifications.map((notification) => (
              <SwipeToDeleteNotification key={notification.id} onDelete={() => deleteNotificationMutation.mutate(notification.id)}>
                <div className={`p-4 bg-[#07152f] hover:bg-[#102342] transition-colors ${!notification.isRead ? "!bg-[#102b52]" : ""}`}
                  data-testid={`notification-${notification.id}`}>
                  <div className="flex items-start space-x-3">
                    <div className={`w-2 h-2 rounded-full mt-2 flex-shrink-0 ${!notification.isRead ? "bg-blue-500" : "bg-gray-300"}`} />
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm font-medium text-white">{notification.title}</h4>
                      <p className="text-sm text-white/80 mt-1">{notification.message}</p>
                    </div>
                  </div>
                </div>
              </SwipeToDeleteNotification>
            ))}
          </div>
        </div>,
        document.body
      )}

      {/* Hamburger Menu Dropdown */}
      {showHamburgerMenu && (
        <div className="hamburger-dropdown fixed top-20 right-4 w-48 bg-blue-950/95 backdrop-blur-lg border border-white/20 rounded-lg shadow-xl z-[999999]">
          <div className="py-1">
            <button
              className="flex items-center w-full px-4 py-2 text-sm text-white hover:bg-white/10 transition-colors"
              onClick={() => {
                setShowHamburgerMenu(false);
                setLocation("/");
              }}
              data-testid="menu-home"
            >
              <Home className="h-4 w-4 mr-3" />
              Dashboard
            </button>
            <button
              className="flex items-center w-full px-4 py-2 text-sm text-white hover:bg-white/10 transition-colors"
              onClick={() => {
                setShowHamburgerMenu(false);
                setLocation("/viewer-settings");
              }}
              data-testid="menu-settings"
            >
              <Settings className="h-4 w-4 mr-3" />
              Settings
            </button>
            <button
              className="flex items-center w-full px-4 py-2 text-sm text-white hover:bg-white/10 transition-colors"
              onClick={() => {
                setShowHamburgerMenu(false);
                setLocation("/cart");
              }}
              data-testid="menu-cart"
            >
              <ShoppingCart className="h-4 w-4 mr-3" />
              Cart
            </button>
            <button
              className="flex items-center w-full px-4 py-2 text-sm hover:bg-red-500/40 transition-colors text-red-500"
              onClick={() => {
                setShowHamburgerMenu(false);
                handleLogout();
              }}
              data-testid="menu-logout"
            >
              <LogOut className="h-4 w-4 mr-3" />
              Logout
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area - with top padding for header */}
      <div className="pt-20">
        {children}
      </div>
    </div>
  );
}
