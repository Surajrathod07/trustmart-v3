import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Search, Pencil, Package, X } from 'lucide-react';
import { apiRequest, formatInr } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import {
  ProductImage,
  SkeletonBlock,
  EmptyState,
  StatusLabel,
} from '../../components/NeumorphicUI';
import { useAutoSync } from '../../hooks/useAutoSync';
import type { ProductListing, ProductCategory } from '../../types';

const CATEGORIES: Array<'All' | ProductCategory> = [
  'All',
  'Cosmetics',
  'Electronics',
  'Pharmaceuticals',
  'Apparel',
];

const DEFAULT_CATEGORY_IMAGES: Record<ProductCategory, string> = {
  Cosmetics: '/src/assets/images/product_cosmetics_serum_1796226663200.jpg',
  Electronics: '/src/assets/images/product_electronics_earbuds_1796226663383.jpg',
  Pharmaceuticals: '/src/assets/images/product_pharma_capsules_1796226662220.jpg',
  Apparel: '/src/assets/images/product_apparel_jacket_1796226665449.jpg',
};

export const ProductCatalogue: React.FC = () => {
  const { showToast } = useToast();
  const [products, setProducts] = useState<ProductListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | ProductCategory>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductListing | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState<ProductCategory>('Electronics');
  const [price, setPrice] = useState('2999');
  const [modelNumber, setModelNumber] = useState('');
  const [manufacturingDetails, setManufacturingDetails] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');

  const loadProducts = useCallback(async () => {
    try {
      const data = await apiRequest<{ products: ProductListing[] }>('/api/company/products');
      setProducts(data.products);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load products', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useAutoSync(() => {
    void loadProducts();
  });

  const openCreateModal = () => {
    setEditing(null);
    setName('');
    setBrand('');
    setCategory('Electronics');
    setPrice('2999');
    setModelNumber('');
    setManufacturingDetails('');
    setDescription('');
    setImageUrl('');
    setModalOpen(true);
  };

  const openEditModal = (p: ProductListing) => {
    setEditing(p);
    setName(p.name);
    setBrand(p.brand);
    setCategory(p.category);
    setPrice(String(p.price));
    setModelNumber(p.modelNumber || '');
    setManufacturingDetails(p.manufacturingDetails || '');
    setDescription(p.description);
    setImageUrl(p.imageUrl);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name,
        brand,
        category,
        price: Number(price),
        modelNumber,
        manufacturingDetails,
        description,
        imageUrl: imageUrl.trim() || DEFAULT_CATEGORY_IMAGES[category],
      };

      if (editing) {
        await apiRequest(`/api/company/products/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast('Product metadata updated.', 'success');
      } else {
        await apiRequest('/api/company/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Product listing created.', 'success');
      }
      setModalOpen(false);
      await loadProducts();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save product', 'error');
    } finally {
      setSaving(false);
    }
  };

  const filtered = products.filter((p) => {
    const matchesCat = categoryFilter === 'All' || p.category === categoryFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q) ||
      p.modelNumber.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
            Product Catalogue
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Create product listings before registering individual serialized units.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="neu-btn-primary rounded-xl px-4 py-2.5 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>New Product Listing</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-4 items-stretch md:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name, brand, or model..."
            aria-label="Search products"
            className="w-full neu-input rounded-xl pl-10 pr-4 py-2.5 text-sm"
          />
        </div>

        <div className="flex items-center gap-1.5 p-1 neu-inset rounded-xl overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                categoryFilter === cat ? 'neu-card-sm text-[#059669]' : 'text-slate-600'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 3 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-72" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Package className="w-6 h-6" />}
          title="No matching product listings"
          description="Create a new product listing or adjust your search and category filters."
          action={
            <button
              type="button"
              onClick={openCreateModal}
              className="neu-btn-primary rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer"
            >
              Create Product Listing
            </button>
          }
        />
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((product) => (
            <article key={product.id} className="neu-card rounded-2xl overflow-hidden flex flex-col">
              <div className="h-44 bg-[#E3E6EB]">
                <ProductImage
                  src={product.imageUrl}
                  alt={product.name}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span>
                      {product.category} · {product.brand}
                    </span>
                    {product.modelNumber && (
                      <span className="font-mono-tabular">{product.modelNumber}</span>
                    )}
                  </div>
                  <h2 className="font-display font-bold text-lg text-[#1A202C] mt-1">
                    {product.name}
                  </h2>
                  <p className="text-xs text-slate-600 mt-1.5 line-clamp-2 leading-relaxed">
                    {product.description}
                  </p>
                  {product.category === 'Pharmaceuticals' && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 mt-2">
                      Demo SKU — cryptographic seal demo only, not clinically certified.
                    </p>
                  )}
                </div>

                <div className="mt-4 pt-4 border-t border-slate-300/50 space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center neu-inset rounded-xl p-2.5">
                    <div>
                      <p className="text-[11px] text-slate-500">Registered</p>
                      <p className="text-sm font-bold text-[#1A202C] tabular-nums">
                        {product.registeredUnits ?? 0}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Available</p>
                      <p className="text-sm font-bold text-[#059669] tabular-nums">
                        {product.availableStock}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Assigned</p>
                      <p className="text-sm font-bold text-[#1A202C] tabular-nums">
                        {product.assignedUnits ?? 0}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-display font-bold text-base text-[#1A202C] tabular-nums">
                        {formatInr(product.price)}
                      </p>
                      <StatusLabel
                        status={(product.verifiedUnits ?? 0) > 0 ? 'VERIFIED' : 'AVAILABLE'}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditModal(product)}
                      className="neu-btn rounded-xl px-3.5 py-2 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-modal-title"
        >
          <div className="neu-card rounded-3xl max-w-xl w-full p-6 my-8">
            <div className="flex items-center justify-between mb-5">
              <h2 id="product-modal-title" className="font-display text-xl font-bold text-[#1A202C]">
                {editing ? 'Edit Product Listing' : 'Create Product Listing'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="neu-btn rounded-lg p-2 text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="prod-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    Product Name
                  </label>
                  <input
                    id="prod-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Precision Pulse Watch"
                    className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="prod-brand" className="block text-xs font-semibold text-slate-700 mb-1">
                    Brand
                  </label>
                  <input
                    id="prod-brand"
                    type="text"
                    required
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="e.g. Aegis Precision"
                    className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="prod-cat" className="block text-xs font-semibold text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    id="prod-cat"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ProductCategory)}
                    className="w-full neu-input rounded-xl px-3 py-2.5 text-sm"
                  >
                    <option value="Cosmetics">Cosmetics</option>
                    <option value="Electronics">Electronics</option>
                    <option value="Pharmaceuticals">Pharmaceuticals</option>
                    <option value="Apparel">Apparel</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="prod-price" className="block text-xs font-semibold text-slate-700 mb-1">
                    Price (INR)
                  </label>
                  <input
                    id="prod-price"
                    type="number"
                    min={1}
                    required
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="prod-model" className="block text-xs font-semibold text-slate-700 mb-1">
                    Model Number
                  </label>
                  <input
                    id="prod-model"
                    type="text"
                    value={modelNumber}
                    onChange={(e) => setModelNumber(e.target.value)}
                    placeholder="e.g. APW-2026"
                    className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="prod-mfg" className="block text-xs font-semibold text-slate-700 mb-1">
                  Manufacturing Details
                </label>
                <input
                  id="prod-mfg"
                  type="text"
                  value={manufacturingDetails}
                  onChange={(e) => setManufacturingDetails(e.target.value)}
                  placeholder="Facility location, compliance standard, seal specification"
                  className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="prod-img" className="block text-xs font-semibold text-slate-700 mb-1">
                  Product Image URL (optional — defaults to category studio photo)
                </label>
                <input
                  id="prod-img"
                  type="text"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="Leave blank to use built-in category photography"
                  className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label htmlFor="prod-desc" className="block text-xs font-semibold text-slate-700 mb-1">
                  Description
                </label>
                <textarea
                  id="prod-desc"
                  required
                  minLength={10}
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe physical product specifications and packaging seal..."
                  className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="neu-btn rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="neu-btn-primary rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
