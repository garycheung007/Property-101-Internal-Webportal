
import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { Contractor, ContractorCategory, NotingMethod, NotingRequirement } from '../types';
import { HardHat, Search, Plus, Phone, Mail, Edit2, Trash2, X, Info, PlusCircle, MinusCircle, Loader2, Save, ArrowUpDown, ChevronUp, ChevronDown, Star, Building, AlertCircle } from 'lucide-react';
import { useDialog } from '../contexts/DialogContext';

const ContractorList: React.FC = () => {
    const navigate = useNavigate();
    const { contractors, addContractor, updateContractor, deleteContractor, systemSettings, complexes } = useData();
    const { user, hasPermission } = useAuth();
    const [searchTerm, setSearchTerm] = useState('');
    const [filterCategory, setFilterCategory] = useState('all');
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
    const [showPreferredOnly, setShowPreferredOnly] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingContractor, setEditingContractor] = useState<Contractor | null>(null);
    const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());
    const [deleteTarget, setDeleteTarget] = useState<Contractor | null>(null);
    const [deleteError, setDeleteError] = useState('');

    const allCategories = Array.from(new Set([
        ...(systemSettings.contractorCategories || []),
        ...contractors.map(c => c.category),
    ])).filter(Boolean).sort();

    const filteredContractors = contractors
        .filter(c =>
            (!showPreferredOnly || c.isPreferred) &&
            (filterCategory === 'all' || c.category === filterCategory) &&
            (c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
             c.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
             c.contactPerson.toLowerCase().includes(searchTerm.toLowerCase()))
        )
        .sort((a, b) => {
            if (a.isPreferred && !b.isPreferred) return -1;
            if (!a.isPreferred && b.isPreferred) return 1;
            return sortDir === 'asc' ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name);
        });

    const handleEdit = (c: Contractor) => {
        setEditingContractor(c);
        setIsModalOpen(true);
    };

    const handleTogglePreferred = async (c: Contractor) => {
        await updateContractor({ ...c, isPreferred: !c.isPreferred });
    };

    const handleDelete = (e: React.MouseEvent, contractor: Contractor) => {
        e.preventDefault();
        e.stopPropagation();
        if (!contractor.id) return;
        setDeleteError('');
        setDeleteTarget(contractor);
    };

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return;
        setDeletingIds(prev => new Set(prev).add(deleteTarget.id));
        try {
            await deleteContractor(deleteTarget.id);
            setDeleteTarget(null);
        } catch (err: any) {
            setDeleteError(err.message || 'Delete failed. Please try again.');
        } finally {
            setDeletingIds(prev => { const next = new Set(prev); next.delete(deleteTarget.id); return next; });
        }
    };

    const handleCloseModal = () => {
        setIsModalOpen(false);
        setEditingContractor(null);
    };

    const handleSaveContractor = async (c: Contractor) => {
        if (editingContractor) {
            await updateContractor(c);
        } else {
            await addContractor(c);
        }
        handleCloseModal();
    };

    const getCoverageCount = (contractor: Contractor) => complexes.filter(c => !c.isArchived && (
        c.insuranceBroker === contractor.name ||
        c.insuranceUnderwriter === contractor.name ||
        c.insuranceValuer === contractor.name ||
        c.bwofConsultant === contractor.name ||
        c.complianceCompany === contractor.name ||
        c.waterRateContractorId === contractor.id
    )).length;

    const coverageGaps = [
        { label: 'Insurance Broker', filter: (bc: typeof complexes[0]) => !bc.insuranceBroker },
        { label: 'Insurance Valuer', filter: (bc: typeof complexes[0]) => !bc.insuranceValuer },
    ].map(g => ({ ...g, missing: complexes.filter(c => !c.isArchived && g.filter(c)) })).filter(g => g.missing.length > 0);

    if (!hasPermission('view_contractors')) return <Navigate to="/" replace />;
    return (
        <div className="space-y-6">
            <div className="flex justify-between items-center">
                <div>
                    <h1 className="text-2xl font-bold text-slate-800 dark:text-white transition-colors">Contractors</h1>
                    <p className="text-slate-500 dark:text-slate-400">Directory of service providers and brokers.</p>
                </div>
                {hasPermission('manage_contractors') && (
                <button
                    onClick={() => setIsModalOpen(true)}
                    className="bg-pink-600 hover:bg-pink-700 text-white px-5 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 shadow-lg transition-all"
                >
                    <Plus size={18} /> Add Contractor
                </button>
                )}
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-800 overflow-hidden transition-colors">
                <div className="p-4 border-b border-slate-100 dark:border-slate-800 transition-colors flex flex-col sm:flex-row gap-3">
                    <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={18} />
                        <input
                            type="text"
                            placeholder="Search by name or contact..."
                            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-pink-500 text-sm transition-all"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                    <select
                        className="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-white text-sm outline-none focus:ring-2 focus:ring-pink-500 transition-all"
                        value={filterCategory}
                        onChange={(e) => setFilterCategory(e.target.value)}
                    >
                        <option value="all">All Categories</option>
                        {allCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                    </select>
                    <button
                        onClick={() => setShowPreferredOnly(p => !p)}
                        className={`flex items-center gap-1.5 px-3 py-2.5 rounded-xl border text-sm font-bold transition-all whitespace-nowrap ${showPreferredOnly ? 'bg-amber-100 border-amber-300 text-amber-700 dark:bg-amber-900/30 dark:border-amber-700 dark:text-amber-400' : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-amber-300 hover:text-amber-600 dark:hover:text-amber-400'}`}
                    >
                        <Star size={15} className={showPreferredOnly ? 'fill-amber-500 text-amber-700 dark:text-amber-400' : ''} />
                        Preferred
                    </button>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm text-slate-600 dark:text-slate-400">
                        <thead className="bg-slate-50 dark:bg-slate-800/50 text-xs font-bold text-slate-500 dark:text-slate-400">
                            <tr>
                                <th className="px-6 py-4">
                                    <button onClick={() => setSortDir(d => d === 'asc' ? 'desc' : 'asc')} className="flex items-center gap-1.5 hover:text-pink-600 transition-colors">
                                        Company
                                        {sortDir === 'asc' ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                    </button>
                                </th>
                                <th className="px-6 py-4">Category</th>
                                <th className="px-6 py-4">Contact</th>
                                <th className="px-6 py-4 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {filteredContractors.map((c) => {
                                const isDeleting = deletingIds.has(c.id);
                                const coverageCount = getCoverageCount(c);
                                return (
                                    <tr key={c.id} className={`hover:bg-slate-50/50 dark:hover:bg-slate-800/50 transition-colors ${isDeleting ? 'opacity-40 grayscale pointer-events-none' : ''}`}>
                                        <td className="px-6 py-4">
                                            <div className="flex items-center gap-2">
                                                <div className="font-bold text-slate-800 dark:text-white">{c.name}</div>
                                                {c.isPreferred && (
                                                    <span className="flex items-center gap-0.5 text-[12px] font-bold text-amber-700 dark:text-amber-400">
                                                        <Star size={10} className="fill-amber-500 text-amber-700 dark:text-amber-400" /> Preferred
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-2 mt-0.5">
                                                {coverageCount > 0 ? (
                                                    <span className="flex items-center gap-1 text-[12px] font-bold text-sky-700 dark:text-sky-400">
                                                        <Building size={10} /> {coverageCount} complex{coverageCount !== 1 ? 'es' : ''}
                                                    </span>
                                                ) : (
                                                    <span className="text-[12px] text-slate-500 dark:text-slate-400">Unused</span>
                                                )}
                                                {c.notingRequirements && c.notingRequirements.length > 0 && (
                                                    <span className="text-[12px] text-pink-600 dark:text-pink-400 font-bold flex items-center gap-1">
                                                        <Info size={10} /> Noting Required
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className={`px-2.5 py-1 rounded-lg text-[12px] font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400`}>
                                                {c.category}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4">
                                            <div className="font-medium text-slate-700 dark:text-slate-300">{c.contactPerson}</div>
                                            <div className="text-[12px] text-slate-500 dark:text-slate-400 flex flex-col mt-0.5">
                                                <span>{c.email}</span>
                                                <span>{c.phone}</span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 text-right">
                                            <div className="flex items-center justify-end gap-1">
                                                {hasPermission('manage_contractors') && (
                                                    <button
                                                        onClick={() => handleTogglePreferred(c)}
                                                        className={`p-2 rounded-lg transition-colors ${c.isPreferred ? 'text-amber-700 dark:text-amber-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20' : 'text-slate-500 dark:text-slate-400 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20'}`}
                                                        title={c.isPreferred ? 'Remove preferred status' : 'Mark as preferred'}
                                                    >
                                                        <Star size={16} className={c.isPreferred ? 'fill-amber-500' : ''} />
                                                    </button>
                                                )}
                                                {hasPermission('manage_contractors') && (
                                                <button
                                                    onClick={() => handleEdit(c)}
                                                    className="p-2 text-slate-500 dark:text-slate-400 hover:text-pink-600 hover:bg-pink-50 dark:hover:bg-pink-900/20 rounded-lg transition-colors"
                                                    title="Edit"
                                                >
                                                    <Edit2 size={16} />
                                                </button>
                                                )}
                                                {hasPermission('delete_contractors') && (
                                                <button
                                                    onClick={(e) => handleDelete(e, c)}
                                                    disabled={isDeleting}
                                                    className="p-2 text-slate-500 dark:text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-lg transition-colors disabled:opacity-30"
                                                    title="Delete"
                                                >
                                                    {isDeleting ? <Loader2 size={16} className="animate-spin text-red-600 dark:text-red-400" /> : <Trash2 size={16} />}
                                                </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                            {filteredContractors.length === 0 && (
                                <tr><td colSpan={4} className="p-12 text-center text-slate-500 dark:text-slate-400 italic">No contractors matched your search.</td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {coverageGaps.length > 0 && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm overflow-hidden">
                    <div className="px-6 py-4 border-b dark:border-slate-800 flex items-center gap-2">
                        <AlertCircle size={16} className="text-amber-700 dark:text-amber-400" />
                        <h2 className="text-sm font-bold text-slate-700 dark:text-white">Coverage Gaps</h2>
                        <span className="ml-auto text-[12px] text-slate-500 dark:text-slate-400">Active complexes missing key contractor assignments</span>
                    </div>
                    {coverageGaps.map(g => (
                        <div key={g.label} className="px-6 py-4 border-b dark:border-slate-800 last:border-b-0">
                            <div className="flex items-center gap-2 mb-2">
                                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">{g.label}</span>
                                <span className="text-[12px] font-bold bg-amber-50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/40 px-1.5 py-0.5 rounded">{g.missing.length} missing</span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {g.missing.map(bc => (
                                    <button key={bc.id} onClick={() => navigate(`/complexes?id=${bc.id}`)} className="text-[12px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-pink-100 dark:hover:bg-pink-900/30 hover:text-pink-700 dark:hover:text-pink-300 px-2 py-0.5 rounded cursor-pointer transition-colors">{bc.bcNumber} · {bc.name}</button>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {isModalOpen && (
                <ContractorModal
                    contractor={editingContractor}
                    onClose={handleCloseModal}
                    onSave={handleSaveContractor}
                    categories={systemSettings.contractorCategories || []}
                />
            )}

            {deleteTarget && (
                <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setDeleteTarget(null)}>
                    <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-sm overflow-hidden" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-100 dark:border-slate-800">
                            <div className="p-2 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400"><Trash2 size={16} /></div>
                            <div className="flex-1 min-w-0">
                                <div className="font-bold text-slate-800 dark:text-white text-sm">Remove Contractor</div>
                                <div className="text-[12px] text-slate-500 dark:text-slate-400 truncate">{deleteTarget.name}</div>
                            </div>
                            <button onClick={() => setDeleteTarget(null)} className="text-slate-500 dark:text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"><X size={16} /></button>
                        </div>
                        <div className="p-5 space-y-3">
                            {getCoverageCount(deleteTarget) > 0 && (
                                <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 text-amber-700 dark:text-amber-400 text-xs">
                                    <AlertCircle size={14} className="flex-shrink-0 mt-0.5" />
                                    <span>This contractor is linked to <strong>{getCoverageCount(deleteTarget)}</strong> complex{getCoverageCount(deleteTarget) !== 1 ? 'es' : ''}. Removing them will clear those links.</span>
                                </div>
                            )}
                            <p className="text-sm text-slate-600 dark:text-slate-400">Permanently remove <strong className="text-slate-800 dark:text-white">{deleteTarget.name}</strong> from the system? This cannot be undone.</p>
                            {deleteError && <p className="text-xs text-red-600 dark:text-red-400">{deleteError}</p>}
                            <div className="flex gap-2 pt-1">
                                <button onClick={() => setDeleteTarget(null)} className="flex-1 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">Cancel</button>
                                <button onClick={handleConfirmDelete} disabled={deletingIds.has(deleteTarget.id)} className="flex-1 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold transition-colors disabled:opacity-50">
                                    {deletingIds.has(deleteTarget.id) ? 'Removing…' : 'Yes, Remove'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

const ContractorModal: React.FC<{ 
    contractor: Contractor | null; 
    onClose: () => void; 
    onSave: (c: Contractor) => Promise<void>; 
    categories: string[];
}> = ({ contractor, onClose, onSave, categories }) => {
    const { notice } = useDialog();
    const [form, setForm] = useState<Partial<Contractor>>(contractor || { category: categories[0] || 'General', notingRequirements: [] });
    const [isSaving, setIsSaving] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (form.name && form.category) {
            setIsSaving(true);
            try {
                const finalId = contractor?.id || `cont_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
                await onSave({
                    id: finalId,
                    name: form.name!,
                    category: form.category!,
                    contactPerson: form.contactPerson || '',
                    email: form.email || '',
                    phone: form.phone || '',
                    notingRequirements: form.notingRequirements || [],
                    notingInstructions: form.notingInstructions || ''
                });
            } catch (err: any) {
                notice({ title: 'Could not save', message: err.message });
                setIsSaving(false);
            }
        }
    };

    const addNotingRequirement = () => {
        setForm({ ...form, notingRequirements: [...(form.notingRequirements || []), { method: 'Email', detail: '' }] });
    };

    const updateNotingRequirement = (index: number, field: keyof NotingRequirement, value: string) => {
        const newReqs = [...(form.notingRequirements || [])];
        newReqs[index] = { ...newReqs[index], [field]: value };
        setForm({ ...form, notingRequirements: newReqs });
    };

    const removeNotingRequirement = (index: number) => {
        setForm({ ...form, notingRequirements: (form.notingRequirements || []).filter((_, i) => i !== index) });
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
            <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh] border dark:border-slate-800">
                <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-950 transition-colors">
                    <h3 className="font-bold text-slate-800 dark:text-white text-xs">{contractor ? 'Edit Provider' : 'New Contractor'}</h3>
                    <button onClick={onClose} disabled={isSaving} className="text-slate-500 dark:text-slate-400 hover:text-slate-600 transition-colors p-1"><X size={20} /></button>
                </div>
                <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1 custom-scrollbar">
                    <div className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="md:col-span-2">
                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Company Name</label>
                                <input required type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm focus:ring-2 focus:ring-pink-500 outline-none" value={form.name || ''} onChange={e => setForm({...form, name: e.target.value})} />
                            </div>
                            <div>
                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Category</label>
                                <select 
                                    className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm bg-white outline-none focus:ring-2 focus:ring-pink-500"
                                    value={form.category}
                                    onChange={e => setForm({...form, category: e.target.value})}
                                >
                                    {categories.map(cat => (
                                        <option key={cat} value={cat}>{cat}</option>
                                    ))}
                                    {!categories.includes(form.category || '') && form.category && (
                                        <option value={form.category}>{form.category}</option>
                                    )}
                                </select>
                            </div>
                            <div>
                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Contact Person</label>
                                <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm outline-none focus:ring-2 focus:ring-pink-500" value={form.contactPerson || ''} onChange={e => setForm({...form, contactPerson: e.target.value})} />
                            </div>
                        </div>

                        {form.category === 'Insurance Broker' && (
                            <div className="bg-pink-50/50 dark:bg-pink-900/10 p-4 rounded-2xl border border-pink-100 dark:border-pink-900/20">
                                 <div className="flex justify-between items-center mb-3">
                                    <h4 className="text-[12px] font-bold text-pink-700 dark:text-pink-400">Noting Requirements</h4>
                                    <button 
                                        type="button" 
                                        onClick={addNotingRequirement}
                                        className="text-pink-600 hover:text-pink-800 dark:text-pink-400 text-[12px] font-bold flex items-center gap-1"
                                    >
                                        <PlusCircle size={14} /> Add Method
                                    </button>
                                 </div>
                                 <div className="space-y-3">
                                    {(form.notingRequirements || []).map((nr, index) => (
                                        <div key={index} className="bg-white dark:bg-slate-800 p-3 rounded-xl border border-pink-100 dark:border-pink-900/40 relative group">
                                            <button 
                                                type="button" 
                                                onClick={() => removeNotingRequirement(index)}
                                                className="absolute -top-2 -right-2 text-red-600 dark:text-red-400 bg-white dark:bg-slate-900 rounded-full shadow-sm"
                                            >
                                                <MinusCircle size={18} />
                                            </button>
                                            <div className="grid grid-cols-2 gap-2">
                                                <select 
                                                    className="border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-2 text-xs"
                                                    value={nr.method}
                                                    onChange={e => updateNotingRequirement(index, 'method', e.target.value as NotingMethod)}
                                                >
                                                    <option value="Email">Email</option>
                                                    <option value="Phone Call">Phone</option>
                                                    <option value="Online Submission">Web Portal</option>
                                                </select>
                                                <input 
                                                    type="text" 
                                                    className="border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-lg p-2 text-xs" 
                                                    placeholder="Detail..."
                                                    value={nr.detail} 
                                                    onChange={e => updateNotingRequirement(index, 'detail', e.target.value)} 
                                                />
                                            </div>
                                        </div>
                                    ))}
                                 </div>
                                <div className="mt-3">
                                    <label className="block text-[12px] font-bold text-pink-700 dark:text-pink-400 mb-1">Insurance Noting Instructions</label>
                                    <textarea
                                        className="w-full border border-pink-100 dark:border-pink-900/40 dark:bg-slate-800 dark:text-white rounded-xl p-2.5 text-xs resize-none outline-none focus:ring-2 focus:ring-pink-500"
                                        rows={2}
                                        placeholder="e.g. Email notings to notings@lumley.co.nz"
                                        value={form.notingInstructions || ''}
                                        onChange={e => setForm({ ...form, notingInstructions: e.target.value })}
                                    />
                                </div>
                            </div>
                        )}

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Email</label>
                                <input type="email" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm outline-none focus:ring-2 focus:ring-pink-500" value={form.email || ''} onChange={e => setForm({...form, email: e.target.value})} />
                            </div>
                            <div>
                                <label className="block text-[12px] font-bold text-slate-500 dark:text-slate-400 mb-1">Phone</label>
                                <input type="text" className="w-full border dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-xl p-3 text-sm outline-none focus:ring-2 focus:ring-pink-500" value={form.phone || ''} onChange={e => setForm({...form, phone: e.target.value})} />
                            </div>
                        </div>
                    </div>
                    
                    <button 
                        type="submit" 
                        disabled={isSaving}
                        className="w-full bg-pink-600 hover:bg-pink-700 text-white py-4 rounded-2xl font-bold transition-all shadow-lg flex items-center justify-center gap-2 disabled:opacity-50 text-xs"
                    >
                        {isSaving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                        {isSaving ? 'Processing...' : (contractor ? 'Update Details' : 'Create Contractor')}
                    </button>
                </form>
            </div>
        </div>
    );
};

export default ContractorList;
