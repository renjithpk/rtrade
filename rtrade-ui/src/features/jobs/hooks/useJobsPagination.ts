import { useMemo, useState } from 'react';
import type { JobSummary } from '../types';

const ITEMS_PER_PAGE = 50;

export interface JobsPaginationState {
  currentPage: number;
  itemsPerPage: number;
}

export interface JobsPaginationActions {
  setCurrentPage: (page: number) => void;
  goToFirstPage: () => void;
  goToLastPage: () => void;
  goToNextPage: () => void;
  goToPreviousPage: () => void;
}

export interface JobsPaginationResult {
  paginatedJobs: JobSummary[];
  totalPages: number;
  totalItems: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  state: JobsPaginationState;
  actions: JobsPaginationActions;
}

/**
 * Hook for paginating jobs
 */
export function useJobsPagination(jobs: JobSummary[]): JobsPaginationResult {
  const [currentPage, setCurrentPage] = useState(1);

  const totalItems = jobs.length;
  const totalPages = Math.ceil(totalItems / ITEMS_PER_PAGE);

  const paginatedJobs = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    const endIndex = startIndex + ITEMS_PER_PAGE;
    return jobs.slice(startIndex, endIndex);
  }, [jobs, currentPage]);

  const hasNextPage = currentPage < totalPages;
  const hasPreviousPage = currentPage > 1;

  const goToFirstPage = () => setCurrentPage(1);
  const goToLastPage = () => setCurrentPage(totalPages);
  const goToNextPage = () => setCurrentPage(prev => Math.min(prev + 1, totalPages));
  const goToPreviousPage = () => setCurrentPage(prev => Math.max(prev - 1, 1));

  return {
    paginatedJobs,
    totalPages,
    totalItems,
    hasNextPage,
    hasPreviousPage,
    state: {
      currentPage,
      itemsPerPage: ITEMS_PER_PAGE,
    },
    actions: {
      setCurrentPage,
      goToFirstPage,
      goToLastPage,
      goToNextPage,
      goToPreviousPage,
    },
  };
}