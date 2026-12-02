const tenantPlugin = require('./plugins/tenantPlugin');
const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      enum: [
        'MEMBERSHIP',
        'WORKOUT',
        'TRAINER',
        'ATTENDANCE',
        'PAYMENTS',
        'PAYMENT',
        'ANNOUNCEMENT',
        'SYSTEM',
      ],
      default: 'ANNOUNCEMENT',
      index: true,
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ category: 1, createdAt: -1 });

notificationSchema.plugin(tenantPlugin, { compoundDateIndex: true });

const Notification = mongoose.model('Notification', notificationSchema);

module.exports = Notification;
