import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import exam_start_queue as queue


class QueueTests(unittest.TestCase):
    def test_fifo_metering_expiry_cancellation_and_ticket_binding(self):
        with tempfile.TemporaryDirectory() as folder,patch.object(queue.time,'monotonic') as clock:
            root=Path(folder);clock.return_value=100
            a=queue.poll(root,'exam','a','tab-a');b=queue.poll(root,'exam','b','tab-b')
            self.assertTrue(a['ready']);self.assertFalse(b['ready']);self.assertEqual(b['position'],2)
            with self.assertRaises(ValueError):queue.poll(root,'exam','b','tab-b',join=False,ticket=a['ticket'])
            with self.assertRaises(ValueError):queue.poll(root,'missing','x','tab',join=False,ticket='forged')
            queue.finish(root,'exam','a','tab-a')
            self.assertFalse(queue.poll(root,'exam','b','tab-b',join=False,ticket=b['ticket'])['ready'])
            clock.return_value=101
            self.assertTrue(queue.poll(root,'exam','b','tab-b',join=False,ticket=b['ticket'])['ready'])
            queue.poll(root,'exam','b','tab-b',cancel=True)
            c=queue.poll(root,'exam','c','tab-c');self.assertTrue(c['ready'])
            clock.return_value=130
            d=queue.poll(root,'exam','d','tab-d');self.assertTrue(d['ready'])
            with self.assertRaises(ValueError):queue.poll(root,'exam','c','tab-c',join=False,ticket=c['ticket'])

    def test_replacement_tabs_do_not_take_multiple_places(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);queue.poll(root,'exam','a','tab-a');queue.poll(root,'exam','b','tab-b')
            second=queue.poll(root,'exam','a','other-tab')
            self.assertEqual(second['position'],2)
            self.assertEqual(len(queue._queues[str(root.resolve())]['items']),2)
