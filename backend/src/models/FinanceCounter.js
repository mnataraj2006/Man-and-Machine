const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const financeCounterSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    key: {
      type: String,
      required: true,
      trim: true,
    },
    seq: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

financeCounterSchema.index({ tenantId: 1, key: 1 }, { unique: true });

financeCounterSchema.plugin(tenantPlugin);

const FinanceCounter = mongoose.model('FinanceCounter', financeCounterSchema);

module.exports = FinanceCounter;
