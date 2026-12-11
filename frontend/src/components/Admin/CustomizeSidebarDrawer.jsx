import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  GripVertical,
  Pin,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import adminService from '../../services/adminService.js';
import {
  buildDefaultLayoutObject,
  getAuthorizedAdminNavGroups,
  normalizeLayoutAgainstAuthorized,
  resolveAdminSidebar,
} from '../../config/adminNavigation.js';

export default function CustomizeSidebarDrawer({
  open,
  user,
  personalPrefs,
  gymDefaultPrefs,
  canManageGymDefault = false,
  onClose,
  onSaved,
}) {
  const [scope, setScope] = useState('PERSONAL'); // PERSONAL | GYM_DEFAULT
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dragState, setDragState] = useState(null); // { type: 'GROUP' | 'ITEM', groupId, itemId }

  const authorizedGroups = useMemo(() => getAuthorizedAdminNavGroups(user), [user]);
  const itemById = useMemo(() => {
    const map = new Map();
    for (const g of authorizedGroups) {
      for (const item of g.items) map.set(item.id, item);
    }
    return map;
  }, [authorizedGroups]);

  const groupMetaById = useMemo(() => {
    const map = new Map();
    for (const g of authorizedGroups) map.set(g.id, g.group);
    return map;
  }, [authorizedGroups]);

  useEffect(() => {
    if (!open) return;
    setError('');
    setNotice('');
    const sourceLayout =
      scope === 'GYM_DEFAULT'
        ? gymDefaultPrefs || buildDefaultLayoutObject(authorizedGroups)
        : personalPrefs || gymDefaultPrefs || buildDefaultLayoutObject(authorizedGroups);
    setDraft(normalizeLayoutAgainstAuthorized({ layout: sourceLayout, authorizedGroups }));
  }, [open, scope, personalPrefs, gymDefaultPrefs, authorizedGroups]);

  const previewResolved = useMemo(() => {
    if (!draft) return null;
    return resolveAdminSidebar({
      user,
      personalPrefs: draft,
      gymDefaultPrefs: null,
    });
  }, [user, draft]);

  if (!open || !draft) return null;

  const moveGroup = (groupId, dir) => {
    setDraft((prev) => {
      const idx = prev.groupOrder.indexOf(groupId);
      const nextIdx = idx + dir;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.groupOrder.length) return prev;
      const nextOrder = [...prev.groupOrder];
      const [moved] = nextOrder.splice(idx, 1);
      nextOrder.splice(nextIdx, 0, moved);
      return { ...prev, groupOrder: nextOrder };
    });
  };

  const moveItemInGroup = (groupId, itemId, dir) => {
    setDraft((prev) => {
      const list = [...(prev.groups[groupId] || [])];
      const idx = list.indexOf(itemId);
      const nextIdx = idx + dir;
      if (idx < 0 || nextIdx < 0 || nextIdx >= list.length) return prev;
      const [moved] = list.splice(idx, 1);
      list.splice(nextIdx, 0, moved);
      return { ...prev, groups: { ...prev.groups, [groupId]: list } };
    });
  };

  const moveItemToGroup = (fromGroupId, itemId, toGroupId, targetIndex = null) => {
    if (!itemId || !toGroupId) return;
    setDraft((prev) => {
      const nextGroups = { ...prev.groups };
      for (const gId of Object.keys(nextGroups)) {
        nextGroups[gId] = (nextGroups[gId] || []).filter((id) => id !== itemId);
      }
      const destList = [...(nextGroups[toGroupId] || [])];
      if (targetIndex !== null && targetIndex >= 0 && targetIndex <= destList.length) {
        destList.splice(targetIndex, 0, itemId);
      } else {
        destList.push(itemId);
      }
      nextGroups[toGroupId] = destList;
      return { ...prev, groups: nextGroups };
    });
  };

  const togglePin = (itemId) => {
    setDraft((prev) => {
      const isPinned = prev.pinnedIds.includes(itemId);
      const pinnedIds = isPinned
        ? prev.pinnedIds.filter((id) => id !== itemId)
        : [...prev.pinnedIds, itemId];
      const hiddenIds = isPinned ? prev.hiddenIds : prev.hiddenIds.filter((id) => id !== itemId);
      return { ...prev, pinnedIds, hiddenIds };
    });
  };

  const toggleHide = (itemId) => {
    if (itemById.get(itemId)?.essential) return;
    setDraft((prev) => {
      const isHidden = prev.hiddenIds.includes(itemId);
      const hiddenIds = isHidden
        ? prev.hiddenIds.filter((id) => id !== itemId)
        : [...prev.hiddenIds, itemId];
      const pinnedIds = isHidden ? prev.pinnedIds : prev.pinnedIds.filter((id) => id !== itemId);
      return { ...prev, hiddenIds, pinnedIds };
    });
  };

  const toggleCollapseGroup = (groupId) => {
    setDraft((prev) => {
      const isCol = prev.collapsedGroupIds.includes(groupId);
      const collapsedGroupIds = isCol
        ? prev.collapsedGroupIds.filter((id) => id !== groupId)
        : [...prev.collapsedGroupIds, groupId];
      return { ...prev, collapsedGroupIds };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      if (scope === 'GYM_DEFAULT') {
        const res = await adminService.updateGymDefaultSidebarPreferences(draft);
        setNotice(res.message || 'Gym-wide default sidebar saved.');
        if (onSaved) await onSaved({ scope: 'GYM_DEFAULT', layout: res.gymDefault });
      } else {
        const res = await adminService.updatePersonalSidebarPreferences(draft);
        setNotice(res.message || 'Personal sidebar saved.');
        if (onSaved) await onSaved({ scope: 'PERSONAL', layout: res.personal });
      }
    } catch (err) {
      setError(err.message || 'Failed to save sidebar preferences.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      if (scope === 'GYM_DEFAULT') {
        const res = await adminService.updateGymDefaultSidebarPreferences(null);
        const std = buildDefaultLayoutObject(authorizedGroups);
        setDraft(std);
        setNotice(res.message || 'Reset to standard GymOS layout.');
        if (onSaved) await onSaved({ scope: 'GYM_DEFAULT', layout: null });
      } else {
        const res = await adminService.updatePersonalSidebarPreferences(null);
        const fallback = normalizeLayoutAgainstAuthorized({
          layout: gymDefaultPrefs || buildDefaultLayoutObject(authorizedGroups),
          authorizedGroups,
        });
        setDraft(fallback);
        setNotice(res.message || 'Reset to gym default layout.');
        if (onSaved) await onSaved({ scope: 'PERSONAL', layout: null });
      }
    } catch (err) {
      setError(err.message || 'Failed to reset sidebar layout.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white border border-slate-200 rounded-lg shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden text-slate-900">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Customize Sidebar Navigation</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Drag and drop or use keyboard controls to reorder groups, move pages between groups, pin favorites, or hide unused pages.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scope Switcher */}
        <div className="px-5 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setScope('PERSONAL')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer border ${
                scope === 'PERSONAL'
                  ? 'bg-[var(--accent-solid)] border-[var(--accent-solid)] text-[var(--accent-foreground)]'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              My Sidebar (Personal)
            </button>
            {canManageGymDefault && (
              <button
                type="button"
                onClick={() => setScope('GYM_DEFAULT')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer border ${
                  scope === 'GYM_DEFAULT'
                    ? 'bg-[var(--accent-solid)] border-[var(--accent-solid)] text-[var(--accent-foreground)]'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Gym-Wide Default
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={handleReset}
            className="px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>
              {scope === 'GYM_DEFAULT' ? 'Reset to Standard GymOS Default' : 'Reset to Gym Default'}
            </span>
          </button>
        </div>

        {(error || notice) && (
          <div className="px-5 pt-3">
            {error && (
              <div className="px-3 py-2 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}
            {notice && (
              <div className="px-3 py-2 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{notice}</span>
              </div>
            )}
          </div>
        )}

        {/* Body: Editor + Live Preview */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Left: Editor */}
          <div className="lg:col-span-8 overflow-y-auto p-5 space-y-4 border-r border-slate-200">
            {draft.groupOrder.map((groupId, gIdx) => {
              const groupLabel = groupMetaById.get(groupId) || groupId;
              const items = draft.groups[groupId] || [];
              const isCollapsed = draft.collapsedGroupIds.includes(groupId);

              return (
                <div
                  key={groupId}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move';
                    setDragState({ type: 'GROUP', groupId });
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (!dragState) return;
                    if (dragState.type === 'GROUP' && dragState.groupId !== groupId) {
                      setDraft((prev) => {
                        const order = [...prev.groupOrder];
                        const fromIdx = order.indexOf(dragState.groupId);
                        const toIdx = order.indexOf(groupId);
                        if (fromIdx < 0 || toIdx < 0) return prev;
                        const [moved] = order.splice(fromIdx, 1);
                        order.splice(toIdx, 0, moved);
                        return { ...prev, groupOrder: order };
                      });
                    } else if (dragState.type === 'ITEM') {
                      moveItemToGroup(dragState.groupId, dragState.itemId, groupId);
                    }
                    setDragState(null);
                  }}
                  className="border border-slate-200 rounded-md bg-white overflow-hidden"
                >
                  {/* Group Header */}
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <GripVertical className="w-4 h-4 text-slate-400 cursor-grab" />
                      <button
                        type="button"
                        onClick={() => toggleCollapseGroup(groupId)}
                        className="p-0.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                        title={isCollapsed ? 'Expand group by default' : 'Collapse group by default'}
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                      <span className="text-xs font-semibold text-slate-800">{groupLabel}</span>
                      {isCollapsed && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">
                          Collapsed
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={gIdx === 0}
                        onClick={() => moveGroup(groupId, -1)}
                        className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                        aria-label={`Move ${groupLabel} group up`}
                      >
                        <ArrowUp className="w-3 h-3 text-slate-600" />
                      </button>
                      <button
                        type="button"
                        disabled={gIdx === draft.groupOrder.length - 1}
                        onClick={() => moveGroup(groupId, 1)}
                        className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                        aria-label={`Move ${groupLabel} group down`}
                      >
                        <ArrowDown className="w-3 h-3 text-slate-600" />
                      </button>
                    </div>
                  </div>

                  {/* Group Items */}
                  <div className="divide-y divide-slate-100">
                    {items.length === 0 ? (
                      <div className="px-3 py-3 text-xs text-slate-400 italic">
                        Drop items here or move items into this group.
                      </div>
                    ) : (
                      items.map((itemId, iIdx) => {
                        const item = itemById.get(itemId);
                        if (!item) return null;
                        const Icon = item.icon;
                        const isPinned = draft.pinnedIds.includes(itemId);
                        const isHidden = draft.hiddenIds.includes(itemId);

                        return (
                          <div
                            key={itemId}
                            draggable
                            onDragStart={(e) => {
                              e.stopPropagation();
                              e.dataTransfer.effectAllowed = 'move';
                              setDragState({ type: 'ITEM', groupId, itemId });
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (dragState?.type === 'ITEM' && dragState.itemId !== itemId) {
                                moveItemToGroup(dragState.groupId, dragState.itemId, groupId, iIdx);
                              }
                              setDragState(null);
                            }}
                            className={`px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs transition-colors ${
                              isHidden ? 'bg-slate-50/70 opacity-60' : 'hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <GripVertical className="w-3.5 h-3.5 text-slate-400 cursor-grab shrink-0" />
                              <Icon className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                              <span className="font-medium text-slate-800 truncate">{item.label}</span>
                              {isPinned && (
                                <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 text-[10px] font-medium">
                                  Pinned
                                </span>
                              )}
                              {isHidden && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px]">
                                  Hidden
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <select
                                value={groupId}
                                onChange={(e) => moveItemToGroup(groupId, itemId, e.target.value)}
                                aria-label={`Move ${item.label} to group`}
                                className="px-2 py-1 text-[11px] bg-white border border-slate-200 rounded text-slate-600"
                              >
                                {draft.groupOrder.map((gOpt) => (
                                  <option key={gOpt} value={gOpt}>
                                    {groupMetaById.get(gOpt) || gOpt}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={iIdx === 0}
                                onClick={() => moveItemInGroup(groupId, itemId, -1)}
                                className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                                aria-label={`Move ${item.label} up`}
                              >
                                <ArrowUp className="w-3 h-3 text-slate-600" />
                              </button>
                              <button
                                type="button"
                                disabled={iIdx === items.length - 1}
                                onClick={() => moveItemInGroup(groupId, itemId, 1)}
                                className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                                aria-label={`Move ${item.label} down`}
                              >
                                <ArrowDown className="w-3 h-3 text-slate-600" />
                              </button>
                              <button
                                type="button"
                                onClick={() => togglePin(itemId)}
                                className={`p-1 rounded border cursor-pointer ${
                                  isPinned
                                    ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)]/40 text-[var(--accent-primary)]'
                                    : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'
                                }`}
                                title={isPinned ? 'Unpin from Favorites' : 'Pin to Favorites'}
                                aria-label={isPinned ? `Unpin ${item.label}` : `Pin ${item.label}`}
                              >
                                <Pin className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={item.essential}
                                onClick={() => toggleHide(itemId)}
                                className={`p-1 rounded border cursor-pointer disabled:opacity-30 ${
                                  isHidden
                                    ? 'bg-slate-200 border-slate-300 text-slate-700'
                                    : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'
                                }`}
                                title={
                                  item.essential
                                    ? 'Essential navigation item cannot be hidden'
                                    : isHidden
                                      ? 'Restore item to sidebar'
                                      : 'Hide item into More menu'
                                }
                                aria-label={isHidden ? `Restore ${item.label}` : `Hide ${item.label}`}
                              >
                                {isHidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right: Live Sidebar Preview */}
          <div className="lg:col-span-4 bg-slate-50 overflow-y-auto p-4 space-y-4">
            <div className="text-xs font-semibold text-slate-700">Live Sidebar Preview</div>
            <div className="bg-white border border-slate-200 rounded-md p-3 space-y-3 text-xs">
              {previewResolved?.pinnedItems?.length > 0 && (
                <div className="space-y-1 pb-2 border-b border-slate-100">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 px-2">
                    Favorites
                  </div>
                  {previewResolved.pinnedItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <div key={item.id} className="px-2 py-1.5 rounded flex items-center gap-2 text-slate-800 bg-red-50/50">
                        <Icon className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                        <span className="font-medium truncate">{item.label}</span>
                      </div>
                    );
                  })}
                </div>
              )}

              {previewResolved?.visibleGroups?.map((g) => (
                <div key={g.id} className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 px-2 flex items-center justify-between">
                    <span>{g.group}</span>
                    {g.collapsed && <span className="text-[9px] text-slate-400">(collapsed)</span>}
                  </div>
                  {!g.collapsed &&
                    g.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <div key={item.id} className="px-2 py-1.5 rounded flex items-center gap-2 text-slate-700">
                          <Icon className="w-3.5 h-3.5 text-slate-500" />
                          <span className="truncate">{item.label}</span>
                        </div>
                      );
                    })}
                </div>
              ))}

              {previewResolved?.hiddenItems?.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 px-2">
                    More ({previewResolved.hiddenItems.length} hidden)
                  </div>
                  {previewResolved.hiddenItems.map((item) => (
                    <div key={item.id} className="px-2 py-1 text-slate-500 flex items-center justify-between">
                      <span className="truncate">{item.label}</span>
                      <button
                        type="button"
                        onClick={() => toggleHide(item.id)}
                        className="text-[10px] text-[var(--accent-primary)] hover:underline cursor-pointer"
                      >
                        Restore
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-3.5 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
          >
            Discard
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-4 py-2 rounded-md bg-[var(--accent-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-xs font-medium text-[var(--accent-foreground)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Layout'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
