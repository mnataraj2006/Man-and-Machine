const tenantPlugin = require('./plugins/tenantPlugin');
const mongoose = require('mongoose');

const customRoleSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    permissions: {
      type: [String],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

customRoleSchema.index({ tenantId: 1, name: 1 }, { unique: true });
customRoleSchema.plugin(tenantPlugin);

const CustomRole = mongoose.model('CustomRole', customRoleSchema);

module.exports = CustomRole;
