export const collectionScanExplain = {
  queryPlanner: {
    winningPlan: {
      stage: 'COLLSCAN',
      direction: 'forward',
    },
    rejectedPlans: [],
  },
  executionStats: {
    executionTimeMillis: 18,
    totalDocsExamined: 12_500,
    totalKeysExamined: 0,
    nReturned: 45,
    executionStages: {
      stage: 'COLLSCAN',
      nReturned: 45,
      docsExamined: 12_500,
      works: 12_546,
    },
  },
};

export const indexScanExplain = {
  queryPlanner: {
    winningPlan: {
      queryPlan: {
        stage: 'FETCH',
        inputStage: {
          stage: 'IXSCAN',
          indexName: 'status_1',
          indexKeyPattern: { status: 1 },
          direction: 'forward',
        },
      },
      slotBasedPlan: {
        slots: 'execution details omitted',
      },
    },
    rejectedPlans: [{ stage: 'COLLSCAN', direction: 'forward' }],
  },
  executionStats: {
    executionTimeMillis: 4,
    totalDocsExamined: 45,
    totalKeysExamined: 45,
    nReturned: 45,
    executionStages: {
      stage: 'FETCH',
      nReturned: 45,
      docsExamined: 45,
      inputStage: {
        stage: 'IXSCAN',
        indexName: 'status_1',
        keysExamined: 45,
      },
    },
  },
};

export const shardedAggregateExplain = {
  stages: [
    {
      $cursor: {
        queryPlanner: {
          winningPlan: {
            stage: 'SHARD_MERGE',
            shards: [
              {
                shardName: 'shard-a',
                winningPlan: { stage: 'IXSCAN', indexName: 'createdAt_1' },
              },
              {
                shardName: 'shard-b',
                winningPlan: { stage: 'IXSCAN', indexName: 'createdAt_1' },
              },
            ],
          },
          rejectedPlans: [],
        },
        executionStats: {
          shards: {
            'shard-a': {
              executionStats: {
                executionTimeMillis: 7,
                totalDocsExamined: 20,
                totalKeysExamined: 20,
                nReturned: 10,
              },
            },
            'shard-b': {
              executionStats: {
                executionTimeMillis: 9,
                totalDocsExamined: 30,
                totalKeysExamined: 30,
                nReturned: 15,
              },
            },
          },
        },
      },
    },
    { $sort: { createdAt: 1 } },
  ],
};
