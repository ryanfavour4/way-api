import { MigrationInterface, QueryRunner, TableColumn, TableForeignKey } from 'typeorm';

/**
 * Migration to add nullable `uploaded_by_user_id` to `uploads` table.
 * No backfill – existing rows keep NULL.
 * Foreign key references `users.id` with ON DELETE SET NULL.
 */
export class AddUploadedByUserIdToUploads1732070000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn(
      'uploads',
      new TableColumn({
        name: 'uploaded_by_user_id',
        type: 'int',
        unsigned: true,
        isNullable: true,
      }),
    );

    await queryRunner.createForeignKey(
      'uploads',
      new TableForeignKey({
        columnNames: ['uploaded_by_user_id'],
        referencedTableName: 'users',
        referencedColumnNames: ['id'],
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      }),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('uploads');
    const foreignKey = table?.foreignKeys.find(
      (fk) => fk.columnNames.includes('uploaded_by_user_id'),
    );
    if (foreignKey) {
      await queryRunner.dropForeignKey('uploads', foreignKey);
    }
    await queryRunner.dropColumn('uploads', 'uploaded_by_user_id');
  }
}
