import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Bell, Calendar, Copy, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { Notification, User } from "@shared/schema";

type NotificationAccountType = "user" | "organization";

interface NotificationCenterProps {
  user: User | null;
  accountType: NotificationAccountType;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function relativeTime(value: Date | string | null | undefined) {
  if (!value) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return "Just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return days < 7 ? `${days} ${days === 1 ? "day" : "days"} ago` : new Date(value).toLocaleDateString();
}

function ExpiryTimer({ expiresAt }: { expiresAt: Date | string }) {
  const [remaining, setRemaining] = useState("");
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const update = () => {
      const diff = new Date(expiresAt).getTime() - Date.now();
      if (diff <= 0) { setRemaining("Expired"); setExpired(true); return; }
      const hours = Math.floor(diff / 3600000);
      const minutes = Math.floor((diff % 3600000) / 60000);
      const seconds = Math.floor((diff % 60000) / 1000);
      setRemaining(`${hours}h ${minutes}m ${seconds}s`);
      setExpired(false);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  return <div className={`flex items-center gap-2 text-xs ${expired ? "text-red-400" : "text-green-400"}`}><Calendar className="h-3 w-3" /><span className="font-medium">{expired ? "Code Expired" : `Expires in: ${remaining}`}</span></div>;
}

function SwipeToDelete({ children, onDelete }: { children: React.ReactNode; onDelete: () => void }) {
  const contentRef = useRef<HTMLDivElement>(null);
  const start = useRef<{x:number;y:number}|null>(null);
  const offset = useRef(0);
  const horizontal = useRef(false);
  const suppressClick = useRef(false);
  const apply = (x:number, animate:boolean) => {
    const node = contentRef.current;
    if (!node) return;
    node.style.transition = animate ? "transform 240ms cubic-bezier(0.22, 0.61, 0.36, 1)" : "none";
    node.style.transform = `translate3d(${x}px,0,0)`;
  };
  return <div className="relative overflow-hidden border-b border-white/20" style={{touchAction:"pan-y"}} onPointerDown={e=>{start.current={x:e.clientX,y:e.clientY};offset.current=0;horizontal.current=false;apply(0,false);}} onPointerMove={e=>{if(!start.current)return;const dx=e.clientX-start.current.x,dy=e.clientY-start.current.y;if(!horizontal.current){if(Math.abs(dx)<7||Math.abs(dx)<=Math.abs(dy)*1.15)return;horizontal.current=true;e.currentTarget.setPointerCapture?.(e.pointerId);}if(e.cancelable)e.preventDefault();offset.current=Math.max(-120,Math.min(120,dx));apply(offset.current,false);}} onPointerUp={()=>{if(!start.current)return;const remove=horizontal.current&&Math.abs(offset.current)>=70;start.current=null;horizontal.current=false;if(remove){suppressClick.current=true;apply(offset.current<0?-120:120,true);onDelete();window.setTimeout(()=>{suppressClick.current=false;},350);}else{offset.current=0;apply(0,true);}}} onPointerCancel={()=>{start.current=null;horizontal.current=false;offset.current=0;apply(0,true);}} onClickCapture={e=>{if(suppressClick.current){e.preventDefault();e.stopPropagation();}}}>
    <div className="absolute inset-0 flex items-center justify-between bg-red-600 px-5 text-white"><Trash2 className="h-5 w-5"/><Trash2 className="h-5 w-5"/></div>
    <div ref={contentRef} className="relative z-10" style={{transform:"translate3d(0,0,0)",backfaceVisibility:"hidden"}}>{children}</div>
  </div>;
}

export function NotificationCenter({ user, accountType, open, onOpenChange }: NotificationCenterProps) {
  const { toast } = useToast();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const queryKey = ["/api/notifications", user?.id] as const;
  const { data: notifications = [] } = useQuery<Notification[]>({
    queryKey,
    enabled: !!user?.id,
    queryFn: async () => {
      if (!user?.id) return [];
      const response = await fetch(`/api/notifications/${user.id}`);
      if (!response.ok) throw new Error("Failed to fetch notifications");
      return response.json();
    },
    // Keep the notification list and its header badge current while the
    // dashboard is open, including when requests are submitted from another device.
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
  const invalidate = () => queryClient.invalidateQueries({queryKey});
  const markRead = useMutation({mutationFn:(id:string)=>apiRequest("PATCH",`/api/notifications/${id}/read`),onSuccess:invalidate});
  const remove = useMutation({mutationFn:(id:string)=>{if(!user?.id)throw new Error("Not signed in");return apiRequest("DELETE",`/api/notifications/${user.id}/${id}`);},onSuccess:invalidate,onError:()=>{invalidate();toast({title:"Couldn't delete notification",description:"Please try again.",variant:"destructive"});}});
  const clearAll = useMutation({mutationFn:()=>user?.id?apiRequest("DELETE",`/api/notifications/user/${user.id}/clear-all`):Promise.resolve(),onSuccess:()=>{invalidate();toast({className:"bg-[#07152f] border border-white/20 shadow-2xl text-white",title:"All notifications cleared",description:"Your notification history has been cleared."});}});
  useEffect(()=>{
    const dropdown=dropdownRef.current;
    if(!open||!dropdown)return;
    let startY:number|null=null;
    const onStart=(event:TouchEvent)=>{startY=event.touches[0]?.clientY??null;};
    const onMove=(event:TouchEvent)=>{if(startY===null||!event.touches[0])return;const delta=event.touches[0].clientY-startY;const target=event.target as HTMLElement|null;const area=target?.closest("[data-notification-scroll-area]") as HTMLElement|null;const canScroll=!!area&&area.scrollHeight>area.clientHeight&&(delta<0?area.scrollTop+area.clientHeight<area.scrollHeight-1:area.scrollTop>0);if(Math.abs(delta)>4&&!canScroll&&event.cancelable)event.preventDefault();};
    const reset=()=>{startY=null;};
    dropdown.addEventListener("touchstart",onStart,{passive:true});dropdown.addEventListener("touchmove",onMove,{passive:false});dropdown.addEventListener("touchend",reset,{passive:true});dropdown.addEventListener("touchcancel",reset,{passive:true});
    return()=>{dropdown.removeEventListener("touchstart",onStart);dropdown.removeEventListener("touchmove",onMove);dropdown.removeEventListener("touchend",reset);dropdown.removeEventListener("touchcancel",reset);};
  },[open]);
  if(!open||typeof document==="undefined")return null;
  return createPortal(<div ref={dropdownRef} data-notification-account={accountType} className="notification-dropdown fixed top-16 right-4 sm:right-16 w-72 sm:w-80 max-w-[calc(100vw-2rem)] max-h-[calc(100vh-5rem)] flex flex-col overflow-hidden overscroll-contain bg-[#07152f] rounded-lg shadow-xl border border-white/20 z-[999999] dropdown-enter">
    <div className="p-4 border-b border-white/20"><div className="flex items-center justify-between"><h3 className="text-lg font-semibold text-white">Notifications</h3><div className="flex items-center gap-2">{notifications.length>0&&<Button variant="ghost" size="sm" onClick={()=>clearAll.mutate()} className="text-white/80 hover:text-white text-xs" data-testid="button-clear-all-notifications">Clear All</Button>}<Button variant="ghost" size="sm" onClick={()=>onOpenChange(false)} data-testid="button-close-notifications"><X className="h-4 w-4 text-white hover:text-red-500"/></Button></div></div></div>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-notification-scroll-area style={{maxHeight:"min(24rem, calc(100vh - 9rem))",WebkitOverflowScrolling:"touch",overscrollBehaviorY:"contain",touchAction:"pan-y"}}>
      {notifications.length===0?<div className="p-4 text-center text-white/70">No notifications yet</div>:notifications.map(notification=><SwipeToDelete key={notification.id} onDelete={()=>remove.mutate(notification.id)}><div className={`p-4 bg-[#07152f] hover:bg-[#102342] transition-colors ${!notification.isRead?"!bg-[#102b52]":""}`} data-testid={`notification-${notification.id}`}><div className="flex items-start space-x-3"><div className={`w-2 h-2 rounded-full mt-2 flex-shrink-0 ${!notification.isRead?"bg-blue-500":"bg-gray-300"}`}/><div className="flex-1 min-w-0"><div className="cursor-pointer" onClick={()=>{if(!notification.isRead)markRead.mutate(notification.id);}}><h4 className="text-sm font-medium text-white">{notification.title}</h4>{notification.type!=="upload_code_created"&&<p className="text-sm text-white/80 mt-1">{notification.message}</p>}</div>{notification.type==="upload_code_created"&&notification.uploadCode&&notification.expiresAt&&<div className="mt-3 space-y-2"><div className="flex items-center gap-2"><code className="flex-1 bg-white/10 px-3 py-2 rounded text-white font-mono text-sm border border-white/20">{notification.uploadCode}</code><Button size="sm" variant="ghost" onClick={event=>{event.stopPropagation();navigator.clipboard.writeText(notification.uploadCode!);toast({className:"bg-[#07152f] border border-white/20 shadow-2xl text-white",title:"Copied!",description:"Upload code copied to clipboard"});}} className="text-white hover:bg-white/20" data-testid={`button-copy-code-${notification.id}`}><Copy className="h-4 w-4"/></Button></div><ExpiryTimer expiresAt={notification.expiresAt}/></div>}<p className="text-xs text-white/60 mt-2">{relativeTime(notification.createdAt)}</p></div></div></div></SwipeToDelete>)}
    </div>
  </div>,document.body);
}
