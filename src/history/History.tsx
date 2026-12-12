import * as React from 'react';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { PAGINATION } from '@/config/constants';
import { Comment } from '../types';
import { changeLanguage } from '../utils/i18n';
import { useTheme } from '@/hooks/useTheme';
import { Logger } from '@/utils/logger';
import { ExtensionAPI } from '@/utils/extension-api';
import { countCommentReplies } from '@/utils/comment-tree';
import { formatCommentTimestamp } from '@/utils/date-formatter';
import { HistorySidebar } from './components/HistorySidebar';
import { HistoryDetailPanel } from './components/HistoryDetailPanel';
import { useHistoryData } from './hooks/useHistoryData';
import { useHistoryReanalyze } from './hooks/useHistoryReanalyze';
import { useConfirm } from '@/hooks/useConfirm';

const History: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { confirm, ConfirmHost } = useConfirm();
  const [viewMode, setViewMode] = useState<'comments' | 'analysis' | 'dynamic'>('analysis');
  const [sortBy, setSortBy] = useState<'time' | 'likes' | 'replies'>('likes');
  const [exportPostContentInMarkdown, setExportPostContentInMarkdown] = useState(false);

  const [commentSearchTerm, setCommentSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [commentsPerPage, setCommentsPerPage] = useState(PAGINATION.DEFAULT_PER_PAGE);
  const [isFullscreen, setIsFullscreen] = useState(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('fullscreen') === 'true',
  );
  const listContainerRef = useRef<HTMLDivElement | null>(null);

  const themeState = useTheme();
  const resolvedTheme = themeState?.resolvedTheme;

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const settings = await ExtensionAPI.getSettings();
        if (settings?.language) {
          await changeLanguage(settings.language);
        }
        setExportPostContentInMarkdown(!!settings?.exportPostContentInMarkdown);
      } catch (error) {
        Logger.error('[History] Failed to load settings', { error });
      }
    };

    void loadSettings();
  }, []);

  const {
    fetchHistoryItemById,
    handleClearAll,
    handleDelete,
    handleSearch,
    handleSelectHistoryItem,
    history,
    historyPage,
    historyTotal,
    historyTotalPages,
    loading,
    loadError,
    failedOperation,
    operationPending,
    retryLoadHistory,
    retryDetail,
    retryHistoryOperation,
    searchQuery,
    selectedHistoryId,
    selectedItem,
    selectedItemError,
    selectedItemLoading,
    setHistoryPage,
    setSearchQuery,
    setSelectedItem,
  } = useHistoryData({
    listContainerRef,
    onSelectViewMode: setViewMode,
  });

  const {
    busyElsewhere,
    refreshFailed,
    retryRefresh,
    partialReport,
    handleReanalyze,
    isReanalyzing,
    reanalyzeError,
    reanalyzeDetailedProgress,
    reanalyzeMessage,
    reanalyzeProgress,
    reanalyzeTaskId,
    reanalyzingHistoryId,
    isGeneratingDynamic,
    generateDynamicError,
    handleGenerateDynamicReport,
  } = useHistoryReanalyze({
    selectedItem,
    fetchHistoryItemById,
    setSelectedItem,
  });

  const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleString(i18n?.resolvedLanguage);
  };

  const sortComments = useCallback(
    (comments: Comment[]): Comment[] => {
      const compare = (a: Comment, b: Comment): number => {
        switch (sortBy) {
          case 'time':
            return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
          case 'likes':
            return b.likes - a.likes;
          case 'replies':
            return countCommentReplies(b) - countCommentReplies(a);
          default:
            return 0;
        }
      };

      const sortTree = (items: Comment[]): Comment[] =>
        items.toSorted(compare).map((comment) => ({
          ...comment,
          replies: comment.replies.length > 0 ? sortTree(comment.replies) : comment.replies,
        }));

      return sortTree(comments);
    },
    [sortBy],
  );

  const filterComments = useCallback((comments: Comment[], searchTerm: string) => {
    if (!searchTerm) return { items: comments, matchedCount: 0 };
    let matchedCount = 0;

    const searchLower = searchTerm.toLowerCase();

    const filterRecursive = (items: Comment[]): Comment[] =>
      items.reduce<Comment[]>((matches, comment) => {
        const replies = filterRecursive(comment.replies || []);
        const commentTimestamp = formatCommentTimestamp(comment.timestamp);
        const commentMatches =
          comment.username.toLowerCase().includes(searchLower) ||
          comment.content.toLowerCase().includes(searchLower) ||
          (commentTimestamp && commentTimestamp.toLowerCase().includes(searchLower));

        if (commentMatches) matchedCount++;
        if (commentMatches || replies.length > 0) {
          matches.push({ ...comment, replies });
        }
        return matches;
      }, []);

    return { items: filterRecursive(comments), matchedCount };
  }, []);

  const { processedComments, matchedCount } = React.useMemo(() => {
    const filtered = filterComments(selectedItem?.comments || [], commentSearchTerm);
    return { processedComments: sortComments(filtered.items), matchedCount: filtered.matchedCount };
  }, [selectedItem, commentSearchTerm, sortComments, filterComments]);

  const paginatedComments = React.useMemo(() => {
    const startIndex = (currentPage - 1) * commentsPerPage;
    const endIndex = startIndex + commentsPerPage;
    return processedComments.slice(startIndex, endIndex);
  }, [processedComments, currentPage, commentsPerPage]);

  const totalComments = processedComments.length;
  const totalPages = Math.ceil(totalComments / commentsPerPage);

  React.useEffect(() => {
    setCurrentPage(1);
  }, [commentSearchTerm, selectedItem]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      setIsFullscreen(new URLSearchParams(window.location.search).get('fullscreen') === 'true');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleExitFullscreen = useCallback(() => {
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.delete('fullscreen');
      window.history.replaceState({}, '', url.toString());
    }
    setIsFullscreen(false);
  }, []);

  const changeView = (tab: typeof viewMode) => {
    setViewMode(tab);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    window.history.replaceState({}, '', url.toString());
  };
  const showExit =
    isFullscreen && (viewMode !== 'dynamic' || !selectedItem?.analysis?.dynamicHtml?.trim());

  return (
    <div className="flex h-screen" style={{ backgroundColor: 'var(--bg-secondary)' }}>
      {!isFullscreen && (
        <HistorySidebar
          history={history}
          historyPage={historyPage}
          historyTotal={historyTotal}
          historyTotalPages={historyTotalPages}
          loading={loading}
          loadError={loadError}
          operationError={failedOperation?.kind}
          operationPending={operationPending}
          onRetryLoad={() => void retryLoadHistory()}
          onRetryOperation={() => void retryHistoryOperation()}
          searchQuery={searchQuery}
          selectedHistoryId={selectedHistoryId}
          listContainerRef={listContainerRef}
          onSearchQueryChange={setSearchQuery}
          onSearch={handleSearch}
          onSelectHistoryItem={(item) => {
            void handleSelectHistoryItem(item);
          }}
          onDeleteHistoryItem={(id) => {
            void (async () => {
              const ok = await confirm({
                message: t('history.deleteConfirm'),
                destructive: true,
              });
              await handleDelete(id, ok);
            })();
          }}
          onClearAll={() => {
            void (async () => {
              const ok = await confirm({
                message: t('history.clearAllConfirm'),
                destructive: true,
              });
              await handleClearAll(ok);
            })();
          }}
          onHistoryPageChange={setHistoryPage}
          formatDate={formatDate}
        />
      )}

      <main className="flex-1 flex flex-col min-w-0">
        {showExit && (
          <button
            className="theme-button-secondary self-start px-3 py-2 m-3 text-sm"
            onClick={handleExitFullscreen}
          >
            {t('history.backToHistory')}
          </button>
        )}
        {selectedItemError && selectedHistoryId && (
          <button
            className="theme-button-secondary self-start px-3 py-2 m-3 text-sm"
            onClick={() => void retryDetail()}
          >
            {t('history.retryLoad')}
          </button>
        )}
        {refreshFailed && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 px-5 py-3 text-sm"
            style={{ color: 'var(--accent-danger)' }}
          >
            {t('history.refreshFailed')}
            <button
              className="theme-button-secondary px-3 py-2 shrink-0"
              onClick={() => void retryRefresh()}
            >
              {t('history.retryLoad')}
            </button>
          </div>
        )}
        {!refreshFailed && partialReport && (
          <div role="status" className="px-5 py-3 text-sm">
            {t('history.partialReport')}
          </div>
        )}
        {busyElsewhere && (
          <div role="status" className="px-5 py-3 text-sm">
            {t('history.busyElsewhere')}
          </div>
        )}
        <HistoryDetailPanel
          matchedCount={matchedCount}
          busyElsewhere={busyElsewhere || refreshFailed}
          selectedItem={selectedItem}
          selectedItemError={selectedItemError}
          selectedItemLoading={selectedItemLoading}
          viewMode={viewMode}
          isFullscreen={isFullscreen}
          onExitFullscreen={handleExitFullscreen}
          resolvedTheme={resolvedTheme}
          exportPostContentInMarkdown={exportPostContentInMarkdown}
          commentSearchTerm={commentSearchTerm}
          sortBy={sortBy}
          commentsPerPage={commentsPerPage}
          currentPage={currentPage}
          totalComments={totalComments}
          totalPages={totalPages}
          paginatedComments={paginatedComments}
          isReanalyzing={isReanalyzing}
          reanalyzeError={reanalyzeError}
          reanalyzeDetailedProgress={reanalyzeDetailedProgress}
          reanalyzeMessage={reanalyzeMessage}
          reanalyzeProgress={reanalyzeProgress}
          reanalyzeTaskId={reanalyzeTaskId}
          reanalyzingHistoryId={reanalyzingHistoryId}
          isGeneratingDynamic={isGeneratingDynamic}
          generateDynamicError={generateDynamicError}
          onViewModeChange={changeView}
          onReanalyze={() => {
            void handleReanalyze();
          }}
          onGenerateDynamicReport={() => {
            void handleGenerateDynamicReport();
          }}
          onCommentSearchTermChange={setCommentSearchTerm}
          onSortByChange={setSortBy}
          onCommentsPerPageChange={(value) => {
            setCommentsPerPage(value);
            setCurrentPage(1);
          }}
          onCurrentPageChange={setCurrentPage}
          formatDate={formatDate}
        />
      </main>
      <ConfirmHost />
    </div>
  );
};

export default History;
