import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, ShoppingBag, Eye, X, Package } from 'lucide-react';
import { apiRequest, formatInr } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { ProductImage, SkeletonBlock, EmptyState } from '../../components/NeumorphicUI';
import { useAutoSync } from '../../hooks/useAutoSync';
import type { ProductListing, ProductCategory } from '../../types';

const CATEGORIES: Array<'All' | ProductCategory> = [
  'All',
  'Cosmetics',
  'Electronics',
  'Pharmaceuticals',
  'Apparel',
];

export const ExploreProducts: React.FC = () => {
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [products, setProducts] = useState<ProductListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'All' | ProductCategory>('All');
  const [selectedProduct, setSelectedProduct] = useState<ProductListing | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [orderingId, setOrderingId] = useState<string | null>(null);

  const loadProducts = useCallback(async () => {
    try {
      const data = await apiRequest<{ products: ProductListing[] }>('/api/products');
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

  const placeOrder = async (product: ProductListing) => {
    const qty = quantities[product.id] || 1;
    setOrderingId(product.id);
    try {
      const data = await apiRequest<{ order: { orderNumber: string } }>('/api/customer/orders', {
        method: 'POST',
        body: JSON.stringify({ productListingId: product.id, quantity: qty }),
      });
      showToast(
        `Order ${data.order.orderNumber} placed. Unique verification identity assigned.`,
        'success'
      );
      setSelectedProduct(null);
      await loadProducts();
      navigate('/customer/orders');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to place order', 'error');
    } finally {
      setOrderingId(null);
    }
  };

  const filtered = products.filter((p) => {
    const matchesCat = category === 'All' || p.category === category;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q) ||
      (p.companyName || '').toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
          Explore Registered Products
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Place an order to automatically bind an available physical unit's verification hash to your
          account.
        </p>
      </div>

      <div className="flex flex-col md:flex-row gap-4 justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search products, brands, or manufacturers..."
            aria-label="Search marketplace products"
            className="w-full neu-input rounded-xl pl-10 pr-4 py-2.5 text-sm"
          />
        </div>

        <div className="flex items-center gap-1.5 p-1 neu-inset rounded-xl overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                category === cat ? 'neu-card-sm text-[#059669]' : 'text-slate-600'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-80" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Package className="w-6 h-6" />}
          title="No products match your search"
          description="Try clearing your category filter or search query."
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((product) => {
            const qty = quantities[product.id] || 1;
            const outOfStock = product.availableStock === 0;
            return (
              <article key={product.id} className="neu-card rounded-2xl overflow-hidden flex flex-col">
                <div className="h-48 bg-[#E3E6EB]">
                  <ProductImage
                    src={product.imageUrl}
                    alt={product.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between">
                  <div>
                    <p className="text-xs text-slate-500">
                      <span>{product.category}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{product.brand}</span>
                    </p>
                    <h2 className="font-display font-bold text-lg text-[#1A202C] mt-1">
                      {product.name}
                    </h2>
                    <p className="text-xs text-slate-600 mt-1">
                      Manufacturer: {product.companyName}
                    </p>
                    {product.category === 'Pharmaceuticals' && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 mt-2">
                        Demo SKU — cryptographic seal demo only, not clinically certified.
                      </p>
                    )}
                  </div>

                  <div className="mt-4 pt-4 border-t border-slate-300/50 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-lg text-[#1A202C] tabular-nums">
                        {formatInr(product.price)}
                      </span>
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          outOfStock ? 'text-[#DC2626]' : 'text-[#059669]'
                        }`}
                      >
                        {outOfStock ? 'Out of stock' : `${product.availableStock} units available`}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedProduct(product)}
                        className="neu-btn rounded-xl px-3 py-2.5 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Details</span>
                      </button>

                      {!outOfStock && (
                        <select
                          aria-label={`Quantity for ${product.name}`}
                          value={qty}
                          onChange={(e) =>
                            setQuantities((prev) => ({
                              ...prev,
                              [product.id]: Number(e.target.value),
                            }))
                          }
                          className="neu-input rounded-xl px-2.5 py-2 text-xs font-semibold tabular-nums"
                        >
                          {Array.from(
                            { length: Math.min(5, product.availableStock) },
                            (_, idx) => idx + 1
                          ).map((n) => (
                            <option key={n} value={n}>
                              Qty {n}
                            </option>
                          ))}
                        </select>
                      )}

                      <button
                        type="button"
                        disabled={outOfStock || orderingId === product.id}
                        onClick={() => placeOrder(product)}
                        className="flex-1 neu-btn-primary rounded-xl px-3.5 py-2.5 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        <span>{orderingId === product.id ? 'Placing...' : 'Place Order'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {selectedProduct && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="detail-modal-title"
        >
          <div className="neu-card rounded-3xl max-w-lg w-full p-6">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <p className="text-xs text-slate-500">
                  {selectedProduct.category} · {selectedProduct.brand}
                </p>
                <h2 id="detail-modal-title" className="font-display text-xl font-bold text-[#1A202C]">
                  {selectedProduct.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProduct(null)}
                aria-label="Close details"
                className="neu-btn rounded-lg p-2 text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="h-52 rounded-2xl overflow-hidden bg-[#E3E6EB]">
              <ProductImage
                src={selectedProduct.imageUrl}
                alt={selectedProduct.name}
                className="w-full h-full object-cover"
              />
            </div>

            <p className="mt-4 text-sm text-slate-700 leading-relaxed">
              {selectedProduct.description}
            </p>

            <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div className="neu-inset rounded-xl p-3">
                <dt className="text-slate-500">Manufacturer</dt>
                <dd className="font-semibold text-[#1A202C] mt-0.5">
                  {selectedProduct.companyName}
                </dd>
              </div>
              <div className="neu-inset rounded-xl p-3">
                <dt className="text-slate-500">Model Number</dt>
                <dd className="font-mono-tabular font-semibold text-[#1A202C] mt-0.5">
                  {selectedProduct.modelNumber || 'Standard'}
                </dd>
              </div>
            </dl>

            {selectedProduct.manufacturingDetails && (
              <p className="mt-3 text-xs text-slate-600">
                {selectedProduct.manufacturingDetails}
              </p>
            )}
            {selectedProduct.category === 'Pharmaceuticals' && (
              <p className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                Demonstration pharmaceutical listing — cryptographic unit verification demonstration
                only, not an approved or clinically certified product.
              </p>
            )}

            <div className="mt-5 pt-4 border-t border-slate-300/50 flex items-center justify-between">
              <span className="font-display text-xl font-bold text-[#1A202C] tabular-nums">
                {formatInr(selectedProduct.price)}
              </span>
              <button
                type="button"
                disabled={selectedProduct.availableStock === 0 || orderingId === selectedProduct.id}
                onClick={() => placeOrder(selectedProduct)}
                className="neu-btn-primary rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {orderingId === selectedProduct.id ? 'Placing Order...' : 'Place Order'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
