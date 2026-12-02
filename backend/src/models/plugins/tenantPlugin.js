const mongoose = require('mongoose');

/**
 * Adds a validated, indexed `tenantId` ownership reference to gym-owned schemas.
 */
function tenantPlugin(schema, options = {}) {
  if (!schema.path('tenantId')) {
    schema.add({
      tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant',
        default: null,
        index: true,
      },
    });
  }

  if (options.compoundDateIndex) {
    schema.index({ tenantId: 1, createdAt: -1 });
  }
}

module.exports = tenantPlugin;
