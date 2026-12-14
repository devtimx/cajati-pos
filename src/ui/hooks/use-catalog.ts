import { useCallback, useEffect, useState } from 'react';
import type { Product } from '../../core/domain/entities';
import { appContainer } from '../composition-root';

export function useCatalog(): {
  products: Product[];
  loading: boolean;
  reload: () => Promise<void>;
} {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    const catalog = await appContainer.products.search();
    setProducts(catalog);
    setLoading(false);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { products, loading, reload };
}
