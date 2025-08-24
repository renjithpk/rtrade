// API integration for bucket operations
// Implements HTTP calls matching OpenAPI specification

import { http } from '../../lib/http';
import type {
  Bucket,
  BucketCreate,
  BucketUpdate,
  BucketEvaluationRequest,
  BucketEvaluationJobStatus
} from './types';

// Base URL for bucket endpoints
const BASE_URL = '/api/v1/buckets';

// Bucket CRUD Operations
export const bucketsApi = {
  /**
   * GET /api/v1/buckets - List all buckets
   */
  list: async (): Promise<Bucket[]> => {
    const response = await http.get<Bucket[]>(BASE_URL);
    return response.data;
  },

  /**
   * GET /api/v1/buckets/{bucket_id} - Get bucket by ID
   */
  get: async (id: string): Promise<Bucket> => {
    const response = await http.get<Bucket>(`${BASE_URL}/${id}`);
    return response.data;
  },

  /**
   * POST /api/v1/buckets - Create new bucket
   */
  create: async (bucket: BucketCreate): Promise<Bucket> => {
    const response = await http.post<Bucket>(BASE_URL, bucket);
    return response.data;
  },

  /**
   * PUT /api/v1/buckets/{bucket_id} - Update existing bucket
   */
  update: async (id: string, bucket: BucketUpdate): Promise<Bucket> => {
    const response = await http.put<Bucket>(`${BASE_URL}/${id}`, bucket);
    return response.data;
  },

  /**
   * DELETE /api/v1/buckets/{bucket_id} - Delete bucket
   */
  delete: async (id: string): Promise<void> => {
    await http.delete(`${BASE_URL}/${id}`);
  },
};

// Bucket Evaluation Operations
export const bucketEvaluationApi = {
  /**
   * POST /api/v1/buckets/{bucket_id}/evaluate - Trigger bucket evaluation
   */
  evaluate: async (
    bucketId: string, 
    request?: BucketEvaluationRequest
  ): Promise<BucketEvaluationJobStatus> => {
    const response = await http.post<BucketEvaluationJobStatus>(`${BASE_URL}/${bucketId}/evaluate`, request || null);
    return response.data;
  },

  /**
   * GET /api/v1/jobs/{job_id} - Get evaluation job status
   * Uses generic jobs endpoint to get bucket evaluation status
   */
  getJobStatus: async (jobId: string): Promise<BucketEvaluationJobStatus> => {
    try {
      const response = await http.get<BucketEvaluationJobStatus>(`/api/v1/jobs/${jobId}`);
      return response.data;
    } catch (error) {
      // Individual job endpoints may not be available - return a basic status
      console.warn(`Failed to get job status for ${jobId}, individual job endpoints not available`, error);
      // Return a basic status - the stream should provide actual updates
      return {
        jobId,
        status: 'pending',
        createdAt: new Date().toISOString(),
        startedAt: null,
        finishedAt: null,
        result: null,
        error: null,
      };
    }
  },
};