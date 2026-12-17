import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Zap,
  Wrench,
  ArrowRightLeft,
  Sparkles,
  PenTool,
  LayoutDashboard,
  FileUp,
  Menu,
  X,
  FileText,
} from 'lucide-react';
import {
  AppModuleId,
  CompressionAnalytics,
  PdfDocumentRecord,
  ProcessingLogItem,
  SavedAiSession,
} from './types/pdf';
import { createSamplePdf, inspectPdf } from './lib/pdfEngine';
import {
  appendProcessingHistory,
  appendSavedAiSession,
  clearProcessingHistory,
  formatBytes,
  loadFavoriteTools,
  loadProcessingHistory,
  loadSavedAiSessions,
  toggleFavoriteTool,
} from './lib/storage';
import { CompressModule } from './modules/CompressModule';
import { ToolsModule } from './modules/ToolsModule';
import { ConvertModule } from './modules/ConvertModule';
import { AiLabModule } from './modules/AiLabModule';
import { EditorModule } from './modules/EditorModule';
import { WorkspaceModule } from './modules/WorkspaceModule';

const NAV_ITEMS: Array<{
  id: AppModuleId;
  label: string;
  breadcrumb: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'compress', label: 'Fast Compress', breadcrumb: 'Compress & Analytics', icon: Zap },
  { id: 'tools', label: 'PDF Tools', breadcrumb: 'PDF Management Tools', icon: Wrench },
  { id: 'convert', label: 'Conversion Studio', breadcrumb: 'Conversion Studio', icon: ArrowRightLeft },
  { id: 'ai-lab', label: 'AI PDF Lab', breadcrumb: 'AI PDF Lab', icon: Sparkles },
  { id: 'editor', label: 'PDF Editor', breadcrumb: 'Interactive PDF Editor', icon: PenTool },
  { id: 'workspace', label: 'Workspace & History', breadcrumb: 'Workspace & Analytics', icon: LayoutDashboard },
];

export default function App() {
  const [activeModule, setActiveModule] = useState<AppModuleId>('compress');
  const [documents, setDocuments] = useState<PdfDocumentRecord[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const [history, setHistory] = useState<ProcessingLogItem[]>(() => loadProcessingHistory());
  const [savedAiSessions, setSavedAiSessions] = useState<SavedAiSession[]>(() =>
    loadSavedAiSessions()
  );
  const [favoriteTools, setFavoriteTools] = useState<string[]>(() => loadFavoriteTools());

  const headerFileInputRef = useRef<HTMLInputElement>(null);

  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;
  const activeNav = NAV_ITEMS.find((n) => n.id === activeModule) ?? NAV_ITEMS[0];

  const handleUploadPdf = async (file: File): Promise<PdfDocumentRecord | null> => {
    setIsLoadingDoc(true);
    try {
      const buffer = await file.arrayBuffer();
      const record = await inspectPdf(new Uint8Array(buffer), file.name);
      setDocuments((prev) => [record, ...prev.filter((d) => d.name !== record.name)]);
      setActiveDocId(record.id);
      return record;
    } catch {
      return null;
    } finally {
      setIsLoadingDoc(false);
    }
  };

  const handleLoadSample = async (): Promise<PdfDocumentRecord | null> => {
    setIsLoadingDoc(true);
    try {
      const sample = await createSamplePdf();
      setDocuments((prev) => [sample, ...prev.filter((d) => d.name !== sample.name)]);
      setActiveDocId(sample.id);
      return sample;
    } finally {
      setIsLoadingDoc(false);
    }
  };

  const logOperation = (entry: Omit<ProcessingLogItem, 'id' | 'timestamp'>) => {
    const full: ProcessingLogItem = {
      ...entry,
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
    };
    setHistory(appendProcessingHistory(full));
  };

  const handleCompressionComplete = (analytics: CompressionAnalytics) => {
    logOperation({
      module: 'compress',
      action: `Compressed (${analytics.preset})`,
      fileName: analytics.fileName,
      inputBytes: analytics.originalBytes,
      outputBytes: analytics.compressedBytes,
      savedPercent: analytics.savedPercent,
      durationMs: analytics.durationMs,
    });
  };

  const handleSaveAiSession = (session: Omit<SavedAiSession, 'id' | 'timestamp'>) => {
    const full: SavedAiSession = {
      ...session,
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
    };
    setSavedAiSessions(appendSavedAiSession(full));
  };

  const handleToggleFavorite = (toolId: string) => {
    setFavoriteTools(toggleFavoriteTool(toolId));
  };

  const SidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white border-r border-slate-200 p-4">
      <div className="space-y-6">
        {/* Brand Zone */}
        <div className="flex items-center justify-between px-2 pt-1">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            PDFNEXUS AI
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 lg:hidden cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveModule(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Document Quick Context */}
        <div className="border-t border-slate-100 pt-4">
          <p className="px-2 text-xs font-medium text-slate-500">Active Document</p>
          {activeDoc ? (
            <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
              <div className="flex items-start gap-2">
                <FileText className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                <p className="truncate text-xs font-semibold text-slate-900">{activeDoc.name}</p>
              </div>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {formatBytes(activeDoc.size)} · {activeDoc.pageCount} pages
              </p>
              {documents.length > 1 && (
                <select
                  value={activeDoc.id}
                  onChange={(e) => setActiveDocId(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
                >
                  {documents.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <div className="mt-2 rounded-lg border border-dashed border-slate-200 p-3 text-xs text-slate-500">
              No PDF loaded yet.
            </div>
          )}
        </div>
      </div>

      {/* User Profile */}
      <div className="border-t border-slate-100 pt-4 px-2 flex items-center gap-3">
        {!avatarFailed ? (
          <img
            src="/src/assets/images/workspace_user_avatar_1797496556201.jpg"
            alt="Workspace Member"
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
            className="h-9 w-9 rounded-full object-cover border border-slate-200 shrink-0"
          />
        ) : (
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white shrink-0">
            PN
          </div>
        )}
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-slate-900">Workspace Studio</p>
          <p className="truncate text-xs text-slate-500">100% Free · Local Sandbox</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 bg-slate-900/40"
            />
            <motion.div
              initial={{ x: -264 }}
              animate={{ x: 0 }}
              exit={{ x: -264 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-64 h-full"
            >
              {SidebarContent}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 1-2 clean single-line actions on right */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/95 backdrop-blur-xs px-4 sm:px-8 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="font-display font-semibold text-slate-500 hidden sm:inline">
                PDFNEXUS AI
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-display font-semibold text-slate-900 truncate">
                {activeNav.breadcrumb}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <input
              ref={headerFileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) await handleUploadPdf(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={isLoadingDoc}
              onClick={handleLoadSample}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{isLoadingDoc ? 'Loading...' : 'Sample PDF'}</span>
            </button>
            <button
              type="button"
              disabled={isLoadingDoc}
              onClick={() => headerFileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>Upload PDF</span>
            </button>
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 px-4 sm:px-8 py-6 sm:py-8">
          <div className="mx-auto max-w-6xl">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeModule}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeModule === 'compress' && (
                  <CompressModule
                    activeDoc={activeDoc}
                    onUploadPdf={handleUploadPdf}
                    onLoadSample={handleLoadSample}
                    onCompressionComplete={handleCompressionComplete}
                    onNavigateModule={(mod) => setActiveModule(mod)}
                  />
                )}

                {activeModule === 'tools' && (
                  <ToolsModule
                    activeDoc={activeDoc}
                    favoriteTools={favoriteTools}
                    onToggleFavorite={handleToggleFavorite}
                    onUploadPdf={handleUploadPdf}
                    onLoadSample={handleLoadSample}
                    onLogOperation={logOperation}
                  />
                )}

                {activeModule === 'convert' && (
                  <ConvertModule
                    activeDoc={activeDoc}
                    onUploadPdf={handleUploadPdf}
                    onLoadSample={handleLoadSample}
                    onLogOperation={logOperation}
                  />
                )}

                {activeModule === 'ai-lab' && (
                  <AiLabModule
                    activeDoc={activeDoc}
                    documents={documents}
                    onUploadPdf={handleUploadPdf}
                    onLoadSample={handleLoadSample}
                    onSaveAiSession={handleSaveAiSession}
                    onLogOperation={logOperation}
                  />
                )}

                {activeModule === 'editor' && (
                  <EditorModule
                    activeDoc={activeDoc}
                    onUploadPdf={handleUploadPdf}
                    onLoadSample={handleLoadSample}
                    onLogOperation={logOperation}
                  />
                )}

                {activeModule === 'workspace' && (
                  <WorkspaceModule
                    documents={documents}
                    activeDocId={activeDocId}
                    history={history}
                    savedAiSessions={savedAiSessions}
                    favoriteTools={favoriteTools}
                    onSelectDocument={(id) => setActiveDocId(id)}
                    onClearHistory={() => {
                      clearProcessingHistory();
                      setHistory([]);
                    }}
                    onNavigateModule={(mod) => setActiveModule(mod)}
                  />
                )}
              </motion.div>
            </AnimatePresence>

            {/* Ad Placement Slot (Ready for AdSense / Partner Ad Unit) */}
            <aside
              aria-label="Advertisement slot"
              className="mt-10 rounded-xl border border-slate-200 bg-white px-5 py-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Advertisement · Keeps PDFNEXUS AI 100% Free
                </p>
                <p className="mt-0.5 text-sm font-semibold text-slate-900">
                  Sponsored Ad Unit Slot (Responsive Display Banner)
                </p>
                <p className="text-xs text-slate-500">
                  Connect your ad network publisher ID and slot unit here to monetize free PDF, Word, PowerPoint, and AI tools.
                </p>
              </div>
              <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                728×90 / Responsive
              </span>
            </aside>
          </div>
        </main>
      </div>
    </div>
  );
}
