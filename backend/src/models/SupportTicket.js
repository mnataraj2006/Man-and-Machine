const mongoose = require('mongoose');

const ticketMessageSchema = new mongoose.Schema(
  {
    senderUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    senderRole: { type: String, required: true, trim: true },
    senderName: { type: String, trim: true, default: '' },
    body: { type: String, required: true, trim: true, maxlength: 5000 },
    isInternalNote: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const supportTicketSchema = new mongoose.Schema(
  {
    ticketNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    createdByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    contactPerson: {
      type: String,
      trim: true,
      default: '',
      maxlength: 120,
    },
    contactChannel: {
      type: String,
      enum: ['PHONE', 'WHATSAPP', 'EMAIL', 'PORTAL', 'OTHER'],
      default: 'PORTAL',
    },
    subject: {
      type: String,
      required: [true, 'Ticket subject is required'],
      trim: true,
      maxlength: 200,
    },
    description: {
      type: String,
      required: [true, 'Ticket description is required'],
      trim: true,
      maxlength: 5000,
    },
    category: {
      type: String,
      enum: ['GENERAL', 'BILLING', 'TECHNICAL', 'BIOMETRIC', 'MIGRATION', 'ATTENDANCE', 'ACCOUNT_ACCESS', 'FEATURE_REQUEST', 'BUG_REPORT'],
      default: 'GENERAL',
      index: true,
    },
    priority: {
      type: String,
      enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'],
      default: 'MEDIUM',
      index: true,
    },
    status: {
      type: String,
      enum: ['OPEN', 'IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED'],
      default: 'OPEN',
      index: true,
    },
    assignedToUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    resolutionDetails: {
      type: String,
      trim: true,
      default: '',
      maxlength: 5000,
    },
    messages: {
      type: [ticketMessageSchema],
      default: [],
    },
  },
  { timestamps: true }
);

supportTicketSchema.index({ tenantId: 1, createdAt: -1 });
supportTicketSchema.index({ status: 1, priority: 1, updatedAt: -1 });

const SupportTicket = mongoose.model('SupportTicket', supportTicketSchema);

module.exports = SupportTicket;
