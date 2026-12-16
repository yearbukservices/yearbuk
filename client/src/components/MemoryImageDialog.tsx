import type { ReactNode } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight, Trash2 } from "lucide-react";

interface MemoryImageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  schoolName: string;
  year: number | string | null | undefined;
  category: string | null | undefined;
  uploadedBy: string | null | undefined;
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  canDelete?: boolean;
  onDelete?: () => void;
  isDeleting?: boolean;
  deleteTestId?: string;
  previousTestId?: string;
  nextTestId?: string;
  children: ReactNode;
}

export function MemoryImageDialog({
  open,
  onOpenChange,
  title,
  schoolName,
  year,
  category,
  uploadedBy,
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
  canDelete = false,
  onDelete,
  isDeleting = false,
  deleteTestId,
  previousTestId,
  nextTestId,
  children,
}: MemoryImageDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-0.75rem)] sm:w-[calc(100%-2rem)] max-w-4xl max-h-[calc(100dvh-0.75rem)] sm:max-h-[92dvh] overflow-y-auto rounded-2xl border border-white/15 bg-[#0b1d3a] p-0 text-white shadow-none [&>button:last-child]:right-3 [&>button:last-child]:top-3 sm:[&>button:last-child]:right-4 sm:[&>button:last-child]:top-4 [&>button:last-child]:rounded-full [&>button:last-child]:border [&>button:last-child]:border-white/15 [&>button:last-child]:bg-white/10 [&>button:last-child]:p-2 [&>button:last-child]:text-white [&>button:last-child]:opacity-100 [&>button:last-child]:hover:bg-white/20 [&>button:last-child]:ring-0 [&>button:last-child]:ring-offset-0">
        <div>
          <div className="relative bg-[#0b1d3a] px-2 pt-2 sm:px-4 sm:pt-4">
          {hasPrevious && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute left-2 top-1/2 z-20 -translate-y-1/2 text-white hover:bg-white/20"
              onClick={onPrevious}
              data-testid={previousTestId}
              aria-label="Previous image"
            >
              <ChevronLeft className="h-6 w-6" />
            </Button>
          )}
          {hasNext && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute right-2 top-1/2 z-20 -translate-y-1/2 text-white hover:bg-white/20"
              onClick={onNext}
              data-testid={nextTestId}
              aria-label="Next image"
            >
              <ChevronRight className="h-6 w-6" />
            </Button>
          )}
          {children}
          </div>
          <div className="border-t border-white/10 bg-[#0b1d3a] px-4 py-3 sm:px-6 sm:py-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="truncate text-base font-semibold tracking-tight text-white">{title}</h3>
                <p className="mt-0.5 truncate text-sm text-white/60">{schoolName || "Unknown school"}</p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/60">
                <span className="font-medium text-white/85">{year ?? "Year not specified"}</span>
                <span className="h-1 w-1 rounded-full bg-white/30" aria-hidden="true" />
                <span className="capitalize">{category ? category.replace(/_/g, " ") : "Category not specified"}</span>
              </div>
            </div>
            <p className="mt-2 text-xs text-white/40">Uploaded by <span className="text-white/65">{uploadedBy || "Unknown"}</span></p>
            {canDelete && onDelete && (
              <div className="mt-3 flex justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-white/60 shadow-none transition-colors hover:border-red-400/25 hover:bg-red-500/10 hover:text-red-300"
                  onClick={onDelete}
                  disabled={isDeleting}
                  data-testid={deleteTestId}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  {isDeleting ? "Deleting..." : "Delete memory"}
                </Button>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
