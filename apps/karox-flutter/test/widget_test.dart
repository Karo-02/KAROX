import 'package:flutter_test/flutter_test.dart';
import 'package:karox_app/models/task.dart';

void main() {
  test('DownloadTask model calculation smoke test', () {
    final task = DownloadTask(
      id: 'test-1',
      name: 'Windows.11.iso',
      status: TaskStatus.downloading,
      totalBytes: 2000,
      downloadedBytes: 1000,
      downloadSpeed: 100,
      connections: 8,
      saveDir: 'D:\\Downloads',
      uris: ['https://example.com/win.iso'],
      createdAt: 0,
      updatedAt: 0,
    );

    expect(task.progressPercent, equals(50.0));
    expect(task.formattedTotal, equals('1.95 KB'));
    expect(task.eta, equals('10s'));
  });
}
