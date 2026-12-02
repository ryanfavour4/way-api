import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Store } from 'src/stores/entities/store.entity';
import { Category } from 'src/categories/entities/category.entity';
import { Upload } from 'src/uploads/entities/upload.entity';

@Entity('products')
export class Product {
  @PrimaryGeneratedColumn({ unsigned: true })
  id!: number;

  // ---- Store (required) ----------------------------------------------------

  @Column({ unsigned: true })
  store_id!: number;

  @ManyToOne(() => Store, (store) => store.products, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'store_id' })
  store!: Store;

  // ---- Category (optional) -------------------------------------------------

  @Column({ unsigned: true, nullable: true })
  category_id?: number;

  @ManyToOne(() => Category, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'category_id' })
  category?: Category;

  // ---- Image (optional, reuses Upload entity) ------------------------------

  @Column({ unsigned: true, nullable: true })
  image_id?: number;

  @ManyToOne(() => Upload, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'image_id' })
  image?: Upload;

  // ---- Core fields ---------------------------------------------------------

  @Column({ length: 150 })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description?: string;

  // MySQL DECIMAL is returned as string by the driver
  @Column({ type: 'decimal', precision: 10, scale: 2 })
  price!: string;

  @Column({ type: 'int', unsigned: true, default: 0 })
  stock!: number;

  @Column({ name: 'is_available', default: true })
  isAvailable!: boolean;

  // ---- Lifecycle -----------------------------------------------------------

  @CreateDateColumn({ type: 'timestamp' })
  created_at!: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updated_at!: Date;
}
