import mongoose from 'mongoose';

const metricsSchema = new mongoose.Schema(
  {
    executionTimeMs: { type: Number, default: null },
    docsExamined: { type: Number, default: null },
    docsReturned: { type: Number, default: null },
    keysExamined: { type: Number, default: null },
    examinedRatio: { type: Number, default: null },
  },
  { _id: false, strict: 'throw' },
);

const querySummarySchema = new mongoose.Schema(
  {
    filterFieldCount: { type: Number, required: true, min: 0 },
    equalityFieldCount: { type: Number, required: true, min: 0 },
    rangeFieldCount: { type: Number, required: true, min: 0 },
    unclassifiedFieldCount: { type: Number, required: true, min: 0 },
    sortFieldCount: { type: Number, required: true, min: 0 },
    pipelineStages: [{ type: String, maxlength: 100 }],
  },
  { _id: false, strict: 'throw' },
);

const recommendationSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['INDEX_CANDIDATE', 'POTENTIALLY_REDUNDANT'],
      required: true,
    },
    reason: { type: String, required: true, maxlength: 1_000 },
    suggestedIndex: mongoose.Schema.Types.Mixed,
    indexName: { type: String, maxlength: 256 },
    keyPattern: mongoose.Schema.Types.Mixed,
    coveredBy: { type: String, maxlength: 256 },
  },
  { _id: false, strict: 'throw' },
);

const analysisSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    connectionLabel: { type: String, required: true, maxlength: 100 },
    databaseName: { type: String, required: true, maxlength: 63 },
    collectionName: { type: String, required: true, maxlength: 255 },
    operation: {
      type: String,
      enum: ['find', 'countDocuments', 'aggregate'],
      required: true,
    },
    querySummary: { type: querySummarySchema, required: true },
    metrics: { type: metricsSchema, required: true },
    executionStages: [{ type: String, maxlength: 100 }],
    indexesUsed: [{ type: String, maxlength: 256 }],
    recommendations: [recommendationSchema],
    createdAt: { type: Date, default: Date.now, immutable: true },
  },
  { versionKey: false, strict: 'throw' },
);

analysisSchema.index({ userId: 1, createdAt: -1, _id: -1 });
analysisSchema.index({ userId: 1, 'metrics.executionTimeMs': -1, _id: -1 });
analysisSchema.index({ userId: 1, 'metrics.docsExamined': -1, _id: -1 });
analysisSchema.index({ userId: 1, 'metrics.docsReturned': -1, _id: -1 });
analysisSchema.index({ userId: 1, 'metrics.keysExamined': -1, _id: -1 });

const Analysis = mongoose.models.Analysis ?? mongoose.model('Analysis', analysisSchema);

export default Analysis;
