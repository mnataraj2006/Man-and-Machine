const tenantPlugin = require('./plugins/tenantPlugin');
const mongoose = require('mongoose');

const whatsappAutomationSchema = new mongoose.Schema({
  key: { type: String, required: true, trim: true },
  label: { type: String, required: true, trim: true },
  enabled: { type: Boolean, default: false },
  timings: { type: [Number], default: [] },
  templateName: { type: String, trim: true, default: '' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

whatsappAutomationSchema.plugin(tenantPlugin, { compoundDateIndex: true });
whatsappAutomationSchema.index({ tenantId: 1, key: 1 }, { unique: true });

module.exports = mongoose.model('WhatsAppAutomation', whatsappAutomationSchema);
