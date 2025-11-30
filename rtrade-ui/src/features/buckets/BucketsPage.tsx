// Bucket management page - Portfolio section
// Handles bucket CRUD operations, allocation management, strategy assignment

import React, { useState } from 'react';
import { useBuckets, useBucketMutations } from './hooks';
import { BucketEditModal } from './BucketEditModal';
import type { Bucket, BucketCreate } from './types';
import { JSONEditor } from '../../components/JSONEditor';
import styles from './BucketsPage.module.css';

interface BucketsPageProps {
  // Future: may accept filtering/search props
}

export function BucketsPage(_props: BucketsPageProps) {
  const { buckets, loading, error, refetch } = useBuckets();
  const { createBucket, updateBucket, deleteBucket, loading: mutating } = useBucketMutations();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingBucket, setEditingBucket] = useState<Bucket | null>(null);

  const handleCreateBucket = async (bucketData: BucketCreate) => {
    try {
      await createBucket(bucketData);
      setShowCreateForm(false);
      refetch(); // Refresh the list
    } catch (err) {
      console.error('Failed to create bucket:', err);
    }
  };

  const handleEditBucket = async (bucketData: BucketCreate) => {
    if (!editingBucket) return;
    
    try {
      // Convert BucketCreate to BucketUpdate (all fields optional except what we're changing)
      await updateBucket(editingBucket.id, {
        name: bucketData.name,
        symbols: bucketData.symbols,
        strategy: bucketData.strategy,
        allocation: bucketData.allocation,
        notes: bucketData.notes
      });
      setEditingBucket(null);
      refetch(); // Refresh the list
    } catch (err) {
      console.error('Failed to update bucket:', err);
    }
  };

  const handleDeleteBucket = async (id: string, name: string) => {
    if (window.confirm(`Are you sure you want to delete bucket "${name}"?`)) {
      try {
        await deleteBucket(id);
        refetch(); // Refresh the list
      } catch (err) {
        console.error('Failed to delete bucket:', err);
      }
    }
  };

  if (loading) {
    return (
      <div className={styles.container}>
        <div className={styles.loading}>Loading buckets...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={styles.container}>
        <div className={styles.error}>Error: {error}</div>
        <button onClick={refetch} className={styles.retryButton}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h1 className={styles.title}>Portfolio Buckets</h1>
        <div className={styles.actions}>
          <button 
            onClick={() => setShowCreateForm(true)}
            className={styles.createButton}
            disabled={mutating}
          >
            Create Bucket
          </button>
        </div>
      </div>

      {showCreateForm && (
        <BucketCreateForm
          onSubmit={handleCreateBucket}
          onCancel={() => setShowCreateForm(false)}
          loading={mutating}
        />
      )}

      {editingBucket && (
        <BucketEditModal
          bucket={editingBucket}
          onSave={handleEditBucket}
          onCancel={() => setEditingBucket(null)}
          loading={mutating}
          mode="edit"
        />
      )}

      <div className={styles.bucketGrid}>
        {!Array.isArray(buckets) || buckets.length === 0 ? (
          <div className={styles.emptyState}>
            {!Array.isArray(buckets) ? (
              <p>Error: Invalid response from server. Expected array but received: {typeof buckets}</p>
            ) : (
              <>
                <p>No buckets found.</p>
                <p>Create your first bucket to get started with portfolio management.</p>
              </>
            )}
          </div>
        ) : (
          buckets.map((bucket: Bucket) => (
            <BucketCard
              key={bucket.id}
              bucket={bucket}
              onEdit={setEditingBucket}
              onDelete={handleDeleteBucket}
              disabled={mutating}
            />
          ))
        )}
      </div>
    </div>
  );
}

// Bucket card component for the list view
interface BucketCardProps {
  bucket: Bucket;
  onEdit: (bucket: Bucket) => void;
  onDelete: (id: string, name: string) => void;
  disabled?: boolean;
}

function BucketCard({ bucket, onEdit, onDelete, disabled }: BucketCardProps) {
  return (
    <div className={styles.bucketCard}>
      <div className={styles.cardHeader}>
        <h3 className={styles.bucketName}>{bucket.name}</h3>
        <div className={styles.cardActions}>
          <button 
            className={styles.editButton} 
            onClick={() => onEdit(bucket)}
            disabled={disabled}
          >
            Edit
          </button>
          <button 
            className={styles.deleteButton} 
            onClick={() => onDelete(bucket.id, bucket.name)}
            disabled={disabled}
          >
            Delete
          </button>
        </div>
      </div>

      <div className={styles.bucketStats}>
        <div className={styles.stat}>
          <span className={styles.statLabel}>Symbols:</span>
          <span className={styles.statValue}>{bucket.symbols?.length || 0}</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statLabel}>Strategy:</span>
          <span className={styles.statValue}>{bucket.strategy?.template || 'None'}</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statLabel}>Allocation:</span>
          <span className={styles.statValue}>{bucket.allocation?.method || 'equal_weight'}</span>
        </div>
      </div>

      {bucket.notes && (
        <div className={styles.bucketNotes}>
          <p>{bucket.notes}</p>
        </div>
      )}

      <div className={styles.cardFooter}>
        <small className={styles.timestamps}>
          Created: {new Date(bucket.createdAt).toLocaleDateString()}
          {bucket.updatedAt !== bucket.createdAt && (
            <> • Updated: {new Date(bucket.updatedAt).toLocaleDateString()}</>
          )}
        </small>
      </div>
    </div>
  );
}

// Bucket creation form component
interface BucketCreateFormProps {
  onSubmit: (bucket: BucketCreate) => void;
  onCancel: () => void;
  loading?: boolean;
}

function BucketCreateForm({ onSubmit, onCancel, loading }: BucketCreateFormProps) {
  const [formData, setFormData] = useState<BucketCreate>({
    id: '',
    name: '',
    symbols: [],
    strategy: null,
    allocation: {
      method: 'equal_weight',
      topN: 3
    },
    notes: null
  });

  const [symbolsText, setSymbolsText] = useState('');
  const [paramsText, setParamsText] = useState('{}');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    // Parse symbols from comma-separated text
    const symbols = symbolsText
      .split(',')
      .map(s => s.trim())
      .filter(s => s.length > 0);

    // Parse strategy params
    let parsedParams = {};
    try {
      if (paramsText.trim()) {
        parsedParams = JSON.parse(paramsText);
      }
    } catch (err) {
      alert('Invalid JSON in strategy parameters');
      return;
    }

    const bucketData: BucketCreate = {
      ...formData,
      symbols,
      strategy: formData.strategy?.template ? {
        template: formData.strategy.template,
        params: parsedParams
      } : null
    };

    onSubmit(bucketData);
  };

  return (
    <div className={styles.formOverlay}>
      <form onSubmit={handleSubmit} className={styles.createForm}>
        <h2>Create New Bucket</h2>
        
        <div className={styles.formGroup}>
          <label htmlFor="bucketId">Bucket ID:</label>
          <input
            id="bucketId"
            type="text"
            value={formData.id}
            onChange={(e) => setFormData(prev => ({ ...prev, id: e.target.value }))}
            placeholder="my-bucket-id"
            pattern="^[A-Za-z0-9_\-]+$"
            required
          />
          <small>Letters, numbers, underscore, and hyphen only</small>
        </div>

        <div className={styles.formGroup}>
          <label htmlFor="bucketName">Bucket Name:</label>
          <input
            id="bucketName"
            type="text"
            value={formData.name}
            onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
            placeholder="My Trading Bucket"
            required
          />
        </div>

        <div className={styles.formGroup}>
          <label htmlFor="symbols">Symbols (comma-separated):</label>
          <textarea
            id="symbols"
            value={symbolsText}
            onChange={(e) => setSymbolsText(e.target.value)}
            placeholder="AAPL, GOOGL, MSFT, TSLA"
            rows={3}
          />
        </div>

        <div className={styles.formGroup}>
          <label htmlFor="strategyTemplate">Strategy Template:</label>
          <input
            id="strategyTemplate"
            type="text"
            value={formData.strategy?.template || ''}
            onChange={(e) => setFormData(prev => ({
              ...prev,
              strategy: e.target.value ? { template: e.target.value, params: {} } : null
            }))}
            placeholder="ema-crossover"
          />
        </div>

        <div className={styles.formGroup}>
          <label htmlFor="strategyParams">Strategy Parameters (JSON):</label>
          <JSONEditor
            value={paramsText}
            onChange={setParamsText}
            placeholder='{"fast": 5, "slow": 13}'
          />
        </div>

        <div className={styles.formGroup}>
          <label htmlFor="allocationMethod">Allocation Method:</label>
          <select
            id="allocationMethod"
            value={formData.allocation?.method || 'equal_weight'}
            onChange={(e) => setFormData(prev => ({
              ...prev,
              allocation: { ...prev.allocation, method: e.target.value }
            }))}
          >
            <option value="equal_weight">Equal Weight</option>
            <option value="market_cap_weight">Market Cap Weight</option>
            <option value="custom">Custom</option>
          </select>
        </div>

        <div className={styles.formGroup}>
          <label htmlFor="topN">Top N Symbols:</label>
          <input
            id="topN"
            type="number"
            min="1"
            value={formData.allocation?.topN || 3}
            onChange={(e) => setFormData(prev => ({
              ...prev,
              allocation: { ...prev.allocation, topN: parseInt(e.target.value) || 3 }
            }))}
          />
        </div>

        <div className={styles.formGroup}>
          <label htmlFor="notes">Notes:</label>
          <textarea
            id="notes"
            value={formData.notes || ''}
            onChange={(e) => setFormData(prev => ({ ...prev, notes: e.target.value || null }))}
            placeholder="Optional notes about this bucket..."
            rows={3}
          />
        </div>

        <div className={styles.formActions}>
          <button type="button" onClick={onCancel} disabled={loading}>
            Cancel
          </button>
          <button type="submit" disabled={loading}>
            {loading ? 'Creating...' : 'Create Bucket'}
          </button>
        </div>
      </form>
    </div>
  );
}
