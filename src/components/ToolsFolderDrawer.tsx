import React, { memo, useEffect } from 'react';
import {
  Calculator,
  Clock,
  FileText,
  FolderOpen,
  LayoutGrid,
  SlidersHorizontal,
  Timer,
  X,
} from 'lucide-react';

export interface ToolAppItem {
  id: string;
  name: string;
  description?: string;
  icon: React.ComponentType<{ className?: string }>;
  onOpen: () => void;
}

/**
 * Future mini-apps and study utilities can be registered here
 * to appear automatically as tiles inside the Tools app folder.
 */
export const TOOLS_FOLDER_ITEMS: ToolAppItem[] = [];

const EMPTY_SLOT_ICONS = [
  Timer,
  FileText,
  Calculator,
  Clock,
  SlidersHorizontal,
  LayoutGrid,
];

interface ToolsFolderDrawerProps {
  open: boolean;
  sidebarOpen: boolean;
  onClose: () => void;
  tools?: ToolAppItem[];
}

export const ToolsFolderDrawer = memo(function ToolsFolderDrawer({
  open,
  sidebarOpen,
  onClose,
  tools = TOOLS_FOLDER_ITEMS,
}: ToolsFolderDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      {/* Click-outside backdrop */}
      <div
        className="fixed inset-0 z-40 bg-[#0D1529]/25 dark:bg-[#0D1529]/55 lg:bg-transparent lg:dark:bg-transparent"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* App-folder drawer anchored beside the sidebar on desktop, centered sheet on mobile */}
      <aside
        id="tools-folder-drawer"
        role="dialog"
        aria-modal="false"
        aria-labelledby="tools-folder-heading"
        data-testid="tools-folder-drawer"
        className={`fixed z-50 inset-x-4 top-20 mx-auto max-w-sm lg:mx-0 lg:inset-x-auto lg:top-[84px] lg:w-[324px] ${
          sidebarOpen ? 'lg:left-[274px]' : 'lg:left-5'
        } rounded-2xl border border-[#DCE0AC] dark:border-[#243766] bg-white/95 dark:bg-[#131E3A]/95 backdrop-blur-md shadow-xl p-5 space-y-4 transition-[transform,opacity] duration-150`}
      >
        {/* Folder Header */}
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#E2E6B8] dark:border-[#243766]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EFF2C8] dark:bg-[#1A284C] text-[#324E90] dark:text-[#CFD661]">
              <FolderOpen className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="tools-folder-heading"
                className="font-display text-sm font-bold text-[#162342] dark:text-[#FBFDD8] truncate"
              >
                Araçlar Klasörü
              </h2>
              <p className="text-[11px] text-[#5A6B91] dark:text-[#96A9CA] truncate">
                {tools.length > 0 ? `${tools.length} çalışma aracı` : 'Çalışma araçları alanı'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Araçlar klasörünü kapat"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#5A6B91] hover:bg-[#F4F6D2] hover:text-[#162342] dark:text-[#96A9CA] dark:hover:bg-[#1A284C] dark:hover:text-[#FBFDD8] transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* App Grid */}
        {tools.length > 0 ? (
          <div className="grid grid-cols-3 gap-3">
            {tools.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => {
                    tool.onOpen();
                    onClose();
                  }}
                  title={tool.description ?? tool.name}
                  className="group flex flex-col items-center gap-1.5 rounded-xl p-2 text-center hover:bg-[#F4F6D2] dark:hover:bg-[#1A284C] transition-colors"
                >
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E2E6B8] dark:border-[#2A3F73] bg-[#FBFDD8] dark:bg-[#0D1529] text-[#324E90] dark:text-[#53A2C7] group-hover:scale-105 transition-transform shadow-xs">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="w-full line-clamp-2 text-[11px] font-semibold leading-tight text-[#162342] dark:text-[#FBFDD8]">
                    {tool.name}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Empty app-folder grid slots (visual folder preview) */}
            <div aria-hidden="true" className="grid grid-cols-3 gap-2.5 pt-1">
              {EMPTY_SLOT_ICONS.map((SlotIcon, index) => (
                <div
                  key={index}
                  className="aspect-square rounded-2xl border border-dashed border-[#DCE0AC] dark:border-[#2A3F73] bg-[#FBFDD8]/60 dark:bg-[#0D1529]/60 flex items-center justify-center text-[#5A6B91]/45 dark:text-[#96A9CA]/40"
                >
                  <SlotIcon className="h-5 w-5" />
                </div>
              ))}
            </div>

            <div className="text-center space-y-1 px-1">
              <p className="text-xs font-semibold text-[#162342] dark:text-[#FBFDD8]">
                Araç klasörü hazır
              </p>
              <p className="text-[11px] text-[#5A6B91] dark:text-[#96A9CA] leading-relaxed">
                Ekleyeceğiniz çalışma araçları ve mini uygulamalar bu klasörde simge düzeninde yer alacak.
              </p>
            </div>
          </div>
        )}
      </aside>
    </>
  );
});
