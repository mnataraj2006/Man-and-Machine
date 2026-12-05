const escapeRegex = (str = '') => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Normalize and validate pagination, search, and sorting parameters.
 */
const parsePagination = (
  query = {},
  {
    defaultLimit = 25,
    maxLimit = 100,
    allowedSortFields = ['createdAt'],
    defaultSortBy = 'createdAt',
    defaultSortOrder = 'desc',
    maxSearchLength = 100,
  } = {}
) => {
  const rawPage = Number.parseInt(query.page, 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;

  const rawLimit = Number.parseInt(query.limit, 10);
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1
      ? Math.min(maxLimit, rawLimit)
      : Math.min(maxLimit, Math.max(1, defaultLimit));

  const skip = (page - 1) * limit;

  const requestedSortBy = typeof query.sortBy === 'string' ? query.sortBy.trim() : '';
  const sortBy = allowedSortFields.includes(requestedSortBy) ? requestedSortBy : defaultSortBy;

  const rawOrder = String(query.sortOrder || query.order || defaultSortOrder).toLowerCase();
  const sortOrder = rawOrder === 'asc' || rawOrder === '1' ? 1 : -1;

  const rawSearch = typeof query.search === 'string' ? query.search.trim().slice(0, maxSearchLength) : '';
  const search = rawSearch;
  const searchRegex = rawSearch ? new RegExp(escapeRegex(rawSearch), 'i') : null;

  return {
    page,
    limit,
    skip,
    sortBy,
    sortOrder,
    sortDirection: sortOrder === 1 ? 'asc' : 'desc',
    search,
    searchRegex,
  };
};

/**
 * Build standardized pagination metadata.
 */
const buildPaginationMeta = ({ page, limit, total }) => {
  const safeTotal = Math.max(0, Number(total) || 0);
  const safeLimit = Math.max(1, Number(limit) || 25);
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeLimit));
  return {
    total: safeTotal,
    page,
    limit: safeLimit,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
  };
};

module.exports = {
  escapeRegex,
  parsePagination,
  buildPaginationMeta,
};
