const mongoose = require('mongoose');
const { getActiveTenantContext } = require('../../utils/tenantContext');

/**
 * Adds a validated, indexed `tenantId` ownership reference to gym-owned schemas
 * and enforces runtime fail-closed isolation when an authenticated tenant request or
 * system tenant context is active.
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

  const enforceQueryScope = function () {
    const ctx = getActiveTenantContext();
    if (!ctx) return; // Unauthenticated public routes / standalone scripts handle scope explicitly
    if (ctx.isPlatform === true) return; // Explicit Platform Context

    if (!ctx.tenantId || !mongoose.Types.ObjectId.isValid(ctx.tenantId)) {
      const err = new Error('Forbidden: Active tenant context is missing or invalid.');
      err.statusCode = 403;
      throw err;
    }

    const ctxTenantId = new mongoose.Types.ObjectId(String(ctx.tenantId));
    const filter = this.getFilter ? this.getFilter() : {};

    if (filter && Object.prototype.hasOwnProperty.call(filter, 'tenantId')) {
      const fVal = filter.tenantId;
      if (fVal === null || typeof fVal === 'object' && !(fVal instanceof mongoose.Types.ObjectId)) {
        // Reject operator-based tenant bypasses ($ne, $in across tenants, $exists: false, etc.)
        const err = new Error('Forbidden: Invalid tenant filter operator.');
        err.statusCode = 403;
        throw err;
      }
      if (String(fVal) !== String(ctxTenantId)) {
        const err = new Error('Forbidden: Cross-tenant query rejected.');
        err.statusCode = 403;
        throw err;
      }
    } else {
      this.where({ tenantId: ctxTenantId });
    }

    // Prevent mass-assignment mutation of tenantId on update queries (including $rename & pipeline updates)
    if (typeof this.getUpdate === 'function') {
      const upd = this.getUpdate();
      if (Array.isArray(upd)) {
        for (const stage of upd) {
          if (stage && typeof stage === 'object') {
            if (stage.$set && typeof stage.$set === 'object' && Object.prototype.hasOwnProperty.call(stage.$set, 'tenantId')) {
              const v = stage.$set.tenantId;
              if (v === null || String(v) !== String(ctxTenantId)) delete stage.$set.tenantId;
            }
            if (stage.$unset && (stage.$unset === 'tenantId' || (Array.isArray(stage.$unset) && stage.$unset.includes('tenantId')))) {
              const err = new Error('Forbidden: Cannot unset tenantId in update pipeline.');
              err.statusCode = 403;
              throw err;
            }
            if (stage.$addFields && typeof stage.$addFields === 'object' && Object.prototype.hasOwnProperty.call(stage.$addFields, 'tenantId')) {
              delete stage.$addFields.tenantId;
            }
          }
        }
      } else if (upd && typeof upd === 'object') {
        if (upd.tenantId !== undefined && String(upd.tenantId) !== String(ctxTenantId)) {
          delete upd.tenantId;
        }
        if (upd.$set && upd.$set.tenantId !== undefined && String(upd.$set.tenantId) !== String(ctxTenantId)) {
          delete upd.$set.tenantId;
        }
        if (upd.$unset && upd.$unset.tenantId !== undefined) {
          delete upd.$unset.tenantId;
        }
        if (upd.$rename && typeof upd.$rename === 'object') {
          if (Object.prototype.hasOwnProperty.call(upd.$rename, 'tenantId')) {
            delete upd.$rename.tenantId;
          }
          for (const [k, target] of Object.entries(upd.$rename)) {
            if (target === 'tenantId') delete upd.$rename[k];
          }
        }
      }
    }
  };

  const queryOps = [
    'find',
    'findOne',
    'countDocuments',
    'exists',
    'distinct',
    'updateOne',
    'updateMany',
    'findOneAndUpdate',
    'replaceOne',
    'deleteOne',
    'deleteMany',
    'findOneAndDelete',
  ];

  queryOps.forEach((op) => {
    schema.pre(op, enforceQueryScope);
  });

  schema.pre('aggregate', function () {
    const ctx = getActiveTenantContext();
    if (!ctx || ctx.isPlatform === true) return;

    if (!ctx.tenantId || !mongoose.Types.ObjectId.isValid(ctx.tenantId)) {
      const err = new Error('Forbidden: Active tenant context is missing for aggregation.');
      err.statusCode = 403;
      throw err;
    }
    const ctxTenantId = new mongoose.Types.ObjectId(String(ctx.tenantId));
    const pipeline = this.pipeline();
    const first = pipeline[0];
    if (first && first.$geoNear) {
      const geoQuery = first.$geoNear.query && typeof first.$geoNear.query === 'object' ? first.$geoNear.query : {};
      if (Object.prototype.hasOwnProperty.call(geoQuery, 'tenantId')) {
        const gVal = geoQuery.tenantId;
        if (gVal === null || (typeof gVal === 'object' && !(gVal instanceof mongoose.Types.ObjectId)) || String(gVal) !== String(ctxTenantId)) {
          const err = new Error('Forbidden: Cross-tenant $geoNear aggregation rejected.');
          err.statusCode = 403;
          throw err;
        }
      }
      first.$geoNear.query = { ...geoQuery, tenantId: ctxTenantId };
    } else if (first && first.$match && Object.prototype.hasOwnProperty.call(first.$match, 'tenantId')) {
      const mVal = first.$match.tenantId;
      if (mVal === null || (typeof mVal === 'object' && !(mVal instanceof mongoose.Types.ObjectId)) || String(mVal) !== String(ctxTenantId)) {
        const err = new Error('Forbidden: Cross-tenant aggregation rejected.');
        err.statusCode = 403;
        throw err;
      }
    } else {
      pipeline.unshift({ $match: { tenantId: ctxTenantId } });
    }
  });

  schema.pre('save', function () {
    const ctx = getActiveTenantContext();
    if (!ctx || ctx.isPlatform === true) return;

    if (!ctx.tenantId || !mongoose.Types.ObjectId.isValid(ctx.tenantId)) {
      const err = new Error('Forbidden: Cannot persist tenant-owned document without tenant context.');
      err.statusCode = 403;
      throw err;
    }
    const ctxTenantId = new mongoose.Types.ObjectId(String(ctx.tenantId));

    if (this.isNew && !this.tenantId) {
      this.tenantId = ctxTenantId;
      return;
    }
    if (this.tenantId && String(this.tenantId) !== String(ctxTenantId)) {
      const err = new Error('Forbidden: Cannot write document belonging to another tenant.');
      err.statusCode = 403;
      throw err;
    }
    if (!this.isNew && this.isModified('tenantId')) {
      const err = new Error('Forbidden: Reassigning tenantId is not permitted.');
      err.statusCode = 403;
      throw err;
    }
  });

  schema.pre('insertMany', function (docs) {
    const ctx = getActiveTenantContext();
    if (!ctx || ctx.isPlatform === true) return;

    if (!ctx.tenantId || !mongoose.Types.ObjectId.isValid(ctx.tenantId)) {
      const err = new Error('Forbidden: Active tenant context is required for insertMany.');
      err.statusCode = 403;
      throw err;
    }
    const ctxTenantId = new mongoose.Types.ObjectId(String(ctx.tenantId));
    if (Array.isArray(docs)) {
      for (const d of docs) {
        if (!d.tenantId) {
          d.tenantId = ctxTenantId;
        } else if (String(d.tenantId) !== String(ctxTenantId)) {
          const err = new Error('Forbidden: Cross-tenant document in insertMany.');
          err.statusCode = 403;
          throw err;
        }
      }
    }
  });

  // Fail-closed guard for bulkWrite inside tenant context
  schema.pre('bulkWrite', function (ops) {
    const ctx = getActiveTenantContext();
    if (!ctx || ctx.isPlatform === true) return;
    if (!ctx.tenantId || !mongoose.Types.ObjectId.isValid(ctx.tenantId)) {
      const err = new Error('Forbidden: Active tenant context is required for bulkWrite.');
      err.statusCode = 403;
      throw err;
    }
    const ctxTenantId = new mongoose.Types.ObjectId(String(ctx.tenantId));
    if (!Array.isArray(ops)) return;
    for (const op of ops) {
      if (!op || typeof op !== 'object') continue;
      if (op.insertOne && op.insertOne.document) {
        const doc = op.insertOne.document;
        if (!doc.tenantId) doc.tenantId = ctxTenantId;
        else if (String(doc.tenantId) !== String(ctxTenantId)) {
          const err = new Error('Forbidden: Cross-tenant insertOne in bulkWrite.');
          err.statusCode = 403;
          throw err;
        }
      }
      for (const key of ['updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany']) {
        const sub = op[key];
        if (!sub || typeof sub !== 'object') continue;
        sub.filter = sub.filter && typeof sub.filter === 'object' ? sub.filter : {};
        if (Object.prototype.hasOwnProperty.call(sub.filter, 'tenantId')) {
          const fVal = sub.filter.tenantId;
          if (fVal === null || (typeof fVal === 'object' && !(fVal instanceof mongoose.Types.ObjectId)) || String(fVal) !== String(ctxTenantId)) {
            const err = new Error(`Forbidden: Cross-tenant ${key} filter in bulkWrite.`);
            err.statusCode = 403;
            throw err;
          }
        } else {
          sub.filter.tenantId = ctxTenantId;
        }
      }
    }
  });
}

module.exports = tenantPlugin;
