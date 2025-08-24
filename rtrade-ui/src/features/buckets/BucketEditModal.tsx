// Reusable bucket edit modal component
import { useState } from 'react';
import type { Bucket, BucketCreate } from './types';
import { useStrategies } from '../market/hooks';
import type { StrategyDescriptor } from '../market/types';
import { JSONEditor } from '../../components/JSONEditor';
import styles from './BucketEditModal.module.css';

export interface BucketEditModalProps {
  bucket: Bucket;
  onSave: (bucketData: BucketCreate) => void;
  onTry?: (bucketData: BucketCreate) => void; // Optional "Try it" functionality for evaluation page
  onCancel: () => void;
  loading?: boolean;
  mode?: 'edit' | 'test'; // 'edit' for BucketsPage, 'test' for BucketEvaluationPage
}

export function BucketEditModal({
  bucket,
  onSave,
  onTry,
  onCancel,
  loading,
  mode = 'edit'
}: BucketEditModalProps) {
  const { strategies } = useStrategies();
  const [formData, setFormData] = useState<BucketCreate>({
    id: bucket.id,
    name: bucket.name,
    symbols: bucket.symbols || [],
    strategy: bucket.strategy,
    allocation: bucket.allocation || {
      method: 'equal_weight',
      topN: 3
    },
    notes: bucket.notes
  });

  const [symbolsText, setSymbolsText] = useState((bucket.symbols || []).join(', '));
  const [paramsText, setParamsText] = useState(
    bucket.strategy?.params ? JSON.stringify(bucket.strategy.params, null, 2) : '{}'
  );

  const parseBucketData = (): BucketCreate | null => {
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
      return null;
    }

    return {
      ...formData,
      symbols,
      strategy: formData.strategy?.template ? {
        template: formData.strategy.template,
        params: parsedParams
      } : null
    };
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const bucketData = parseBucketData();
    if (bucketData) {
      onSave(bucketData);
    }
  };

  const handleTry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onTry) return;

    const bucketData = parseBucketData();
    if (bucketData) {
      onTry(bucketData);
    }
  };

  return (
    <div className={styles.modalOverlay} onClick={onCancel}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <form className={styles.editForm}>
          <h2>Edit Bucket: {bucket.name}</h2>

          {/* First Grid: Bucket ID and Name */}
          <div className={styles.formGrid}>
            <div className={styles.formGroup}>
              <label htmlFor="editBucketId">Bucket ID:</label>
              <input
                id="editBucketId"
                type="text"
                value={formData.id}
                disabled
                style={{ opacity: 0.6, cursor: 'not-allowed' }}
              />
              <small>Bucket ID cannot be changed after creation</small>
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="editBucketName">Bucket Name:</label>
              <input
                id="editBucketName"
                type="text"
                value={formData.name}
                onChange={(e) => setFormData((prev: BucketCreate) => ({ ...prev, name: e.target.value }))}
                placeholder="My Trading Bucket"
                required
              />
            </div>
          </div>

          {/* Second Grid: Left column (3 fields) + Right column (Strategy Parameters spanning 3 rows) */}
          <div className={styles.formGridComplex}>
            <div className={styles.formGroup}>
              <label htmlFor="editTopN">Top N Symbols:</label>
              <input
                id="editTopN"
                type="number"
                min="1"
                value={formData.allocation?.topN || 3}
                onChange={(e) => setFormData((prev: BucketCreate) => ({
                  ...prev,
                  allocation: { ...prev.allocation, topN: parseInt(e.target.value) || 3 }
                }))}
              />
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="editAllocationMethod">Allocation Method:</label>
              <select
                id="editAllocationMethod"
                value={formData.allocation?.method || 'equal_weight'}
                onChange={(e) => setFormData((prev: BucketCreate) => ({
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
              <label htmlFor="editStrategyTemplate">Strategy Template:</label>
              <select
                id="editStrategyTemplate"
                value={formData.strategy?.template || ''}
                onChange={(e) => {
                  const selectedTemplate = e.target.value;
                  const selectedStrategy = (strategies as StrategyDescriptor[]).find(s => s.name === selectedTemplate);
                  setFormData((prev: BucketCreate) => ({
                    ...prev,
                    strategy: selectedTemplate ? {
                      template: selectedTemplate,
                      params: selectedStrategy?.defaultParams || {}
                    } : null
                  }));
                  // Update the params text area with the default params
                  if (selectedStrategy?.defaultParams) {
                    setParamsText(JSON.stringify(selectedStrategy.defaultParams, null, 2));
                  } else {
                    setParamsText('{}');
                  }
                }}
              >
                <option value="">No strategy</option>
                {(strategies as StrategyDescriptor[]).map(strategy => (
                  <option key={strategy.name} value={strategy.name}>
                    {strategy.name}
                  </option>
                ))}
              </select>
            </div>

            <div className={`${styles.formGroup} ${styles.spanRows}`}>
              <label htmlFor="editStrategyParams">Strategy Parameters (JSON):</label>
              <JSONEditor
                value={paramsText}
                onChange={setParamsText}
                placeholder='{"fast": 5, "slow": 13}'
              />
            </div>
          </div>

          {/* Full Width: Symbols */}
          <div className={`${styles.formGroup} ${styles.fullWidth}`}>
            <label htmlFor="editSymbols">Symbols (comma-separated):</label>
            <textarea
              id="editSymbols"
              value={symbolsText}
              onChange={(e) => setSymbolsText(e.target.value)}
              placeholder="AAPL, GOOGL, MSFT, TSLA"
              rows={3}
            />
          </div>

          {/* Full Width: Notes */}
          <div className={`${styles.formGroup} ${styles.fullWidth}`}>
            <label htmlFor="editNotes">Notes:</label>
            <textarea
              id="editNotes"
              value={formData.notes || ''}
              onChange={(e) => setFormData((prev: BucketCreate) => ({ ...prev, notes: e.target.value || null }))}
              placeholder="Optional notes about this bucket..."
              rows={3}
            />
          </div>

          <div className={styles.formActions}>
            <button type="button" onClick={onCancel} disabled={loading}>
              Cancel
            </button>
            {mode === 'test' && onTry && (
              <button type="button" onClick={handleTry} disabled={loading}>
                {loading ? 'Trying...' : 'Try it'}
              </button>
            )}
            <button type="button" onClick={handleSave} disabled={loading}>
              {loading ? (mode === 'test' ? 'Saving...' : 'Updating...') : (mode === 'test' ? 'Save' : 'Update Bucket')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
