import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Play, Pause, RotateCcw, ChevronLeft, ChevronRight, CheckCircle, AlertTriangle, Plus, ArrowRight, Cpu, Database, BookOpen, ChevronDown, ChevronUp, RefreshCw, Zap, Server, X, Table } from 'lucide-react';
import CCodeViewer from './CCodeViewer';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ScrollArea } from '@/components/ui/scroll-area';

interface Thread {
  id: string;
  processId: number;
  name: string;
  color?: string;
  node?: string;
  coreIndex?: number;
}

interface Process {
  id: number;
  name: string;
  threads: Thread[];
  memorySize: number;
  color: string;
  allocatedNode: string;
  type?: 'memory-heavy' | 'cpu-heavy';
  label?: string;
}

interface MemoryBlock {
  processId: number;
  size: number;
  color: string;
}

interface FlashEvent {
  id: number;
  node: string;
  coreIndex: number;
  isLocal: boolean;
}

interface Stats {
  localAccess: number;
  remoteAccess: number;
  queueTime: number;
  avgLatency: number;
}

interface UMAStats {
  busUtilization: number;
  busRequestsWaiting: number;
  avgLatency: number;
  totalRequests: number;
}

interface BusRequest {
  id: string;
  threadId: string;
  processId: number;
  color: string;
}

interface ResultData {
  title: string;
  summary: string;
  details: {
    label: string;
    value: string;
    color: string;
  }[];
  conclusion: string;
}

type Case2Policy = 'first-touch' | 'immediate' | null;
type Case5Phase = 'topology' | 'p1' | 'p2' | 'p3' | 'decision' | 'running' | 'migration-analysis' | 'post-migration' | 'result';

const NumaSimulator: React.FC = () => {
  const [currentCase, setCurrentCase] = useState(0);
  const [casePhase, setCasePhase] = useState<'intro' | 'setup' | 'waiting' | 'decision' | 'policy-decision' | 'running' | 'result'>('intro');
  const [isRunning, setIsRunning] = useState(false);
  const [processes, setProcesses] = useState<Process[]>([]);
  const [stats, setStats] = useState<Stats>({
    localAccess: 0,
    remoteAccess: 0,
    queueTime: 0,
    avgLatency: 0
  });
  const [memoryBanks, setMemoryBanks] = useState<{ node0: MemoryBlock[]; node1: MemoryBlock[] }>({
    node0: [],
    node1: []
  });
  const [cores, setCores] = useState<{ node0: (Thread | null)[]; node1: (Thread | null)[] }>({
    node0: [null, null, null, null],
    node1: [null, null, null, null]
  });
  const [queue, setQueue] = useState<Thread[]>([]);
  const [runQueue, setRunQueue] = useState<Thread[]>([]);
  const [flashEvents, setFlashEvents] = useState<FlashEvent[]>([]);
  const [bridgeTraffic, setBridgeTraffic] = useState(0);
  const [migrationInProgress, setMigrationInProgress] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState(0);
  const [showDecision, setShowDecision] = useState(false);
  const [resultData, setResultData] = useState<ResultData | null>(null);
  const [showSystemModel, setShowSystemModel] = useState(false);
  
  // Interactive state flags
  const [waitingForP1, setWaitingForP1] = useState(false);
  const [waitingForP2, setWaitingForP2] = useState(false);
  const [waitingForP3, setWaitingForP3] = useState(false);
  const [p1Added, setP1Added] = useState(false);
  const [p2Added, setP2Added] = useState(false);
  const [p3Added, setP3Added] = useState(false);
  const [animatingThreads, setAnimatingThreads] = useState(false);
  const [remoteAccessThreshold] = useState(30);
  
  // Case 2 Policy State
  const [case2Policy, setCase2Policy] = useState<Case2Policy>(null);
  const [showPolicyDecision, setShowPolicyDecision] = useState(false);
  const [case2SimulationComplete, setCase2SimulationComplete] = useState(false);
  const [showComparisonTable, setShowComparisonTable] = useState(false);
  
  // Case 5 (new Global NUMA Optimizer) State
  const [case5Phase, setCase5Phase] = useState<Case5Phase>('topology');
  const [showCase5Decision, setShowCase5Decision] = useState(false);
  const [case5MigrationTriggered, setCase5MigrationTriggered] = useState(false);
  const [case5PostMigration, setCase5PostMigration] = useState(false);
  const [showCase5Analysis, setShowCase5Analysis] = useState(false);
const [case5NoMigration, setCase5NoMigration] = useState(false);

  // UMA (Case 0) specific state
  const [umaStats, setUmaStats] = useState<UMAStats>({
    busUtilization: 0,
    busRequestsWaiting: 0,
    avgLatency: 10,
    totalRequests: 0
  });
  const [busQueue, setBusQueue] = useState<BusRequest[]>([]);
  const [busOverloaded, setBusOverloaded] = useState(false);
  const [umaCores, setUmaCores] = useState<(Thread | null)[]>([null, null, null, null]);
  const [umaMemory, setUmaMemory] = useState<MemoryBlock[]>([]);
  const [coreBlocked, setCoreBlocked] = useState<boolean[]>([false, false, false, false]);
  
  const animationRef = useRef<NodeJS.Timeout | null>(null);
  const remoteAccessCount = useRef(0);
  const queueTimeCounter = useRef(0);
  const timeSliceCounter = useRef(0);
  const case5ObservationCounter = useRef(0);

  const cases = [
    {
      title: "Case 0: UMA – The Bottleneck Problem",
      subtitle: "Why one memory bus breaks multi-core systems",
      shortTitle: "UMA Bottleneck",
      description: "In UMA (Uniform Memory Access), all CPU cores share ONE memory bus to reach ONE memory bank. When many cores request memory at the same time, they must wait in line. This creates a bottleneck called bus contention.",
      numaAware: false,
      isUMA: true
    },
    {
      title: "Case 1: The Perfect World",
      subtitle: "NUMA-Aware Baseline - Ideal Scenario",
      shortTitle: "Perfect Locality",
      description: "Process P1 with 4 threads fits perfectly on Node 0. All threads stay with their data.",
      numaAware: true
    },
    {
      title: "Case 2: Memory Allocation Policies – A Comparison",
      subtitle: "First-Touch vs Balance-on-Fork",
      shortTitle: "Allocation Policies",
      description: "When P2 arrives and Node 0 is full, the OS must decide: allocate memory on Node 0 (force P2 to wait) or allocate on Node 1 (use idle resources). This demonstrates two real NUMA memory allocation policies.",
      numaAware: true
    },
    {
      title: "Case 3: Throughput-First (No Migration)",
      subtitle: "Run Immediately, Accept Remote Access",
      shortTitle: "Throughput-First",
      description: "OS runs threads immediately on available cores even if memory is remote. Memory is NEVER migrated — this OS accepts the latency cost for maximum throughput.",
      numaAware: true
    },
    {
      title: "Case 4: The Migration Event",
      subtitle: "Page Migration in Action",
      shortTitle: "Page Migration",
      description: "After detecting heavy remote access, OS migrates P2's memory to Node 1.",
      numaAware: true
    },
    {
      title: "Case 5: Global NUMA Optimizer",
      subtitle: "Multi-Process Load Balancing with Workload-Aware Migration",
      shortTitle: "Global Optimizer",
      description: "",
      numaAware: true
    }
  ];

  const resetCase = useCallback(() => {
    setIsRunning(false);
    setCasePhase('intro');
    setProcesses([]);
    setStats({ localAccess: 0, remoteAccess: 0, queueTime: 0, avgLatency: 0 });
    setMemoryBanks({ node0: [], node1: [] });
    setCores({ node0: [null, null, null, null], node1: [null, null, null, null] });
    setQueue([]);
    setRunQueue([]);
    setFlashEvents([]);
    setBridgeTraffic(0);
    setMigrationInProgress(false);
    setMigrationProgress(0);
    setShowDecision(false);
    setResultData(null);
    setWaitingForP1(false);
    setWaitingForP2(false);
    setWaitingForP3(false);
    setP1Added(false);
    setP2Added(false);
    setP3Added(false);
    setAnimatingThreads(false);
    remoteAccessCount.current = 0;
    queueTimeCounter.current = 0;
    timeSliceCounter.current = 0;
    // Case 2 reset
    setCase2Policy(null);
    setShowPolicyDecision(false);
    setCase2SimulationComplete(false);
    setShowComparisonTable(false);
    // Case 5 reset
    setCase5Phase('topology');
    setShowCase5Decision(false);
    setCase5MigrationTriggered(false);
    setCase5PostMigration(false);
    // UMA reset
    setUmaStats({ busUtilization: 0, busRequestsWaiting: 0, avgLatency: 10, totalRequests: 0 });
    setBusQueue([]);
    setBusOverloaded(false);
    setUmaCores([null, null, null, null]);
    setUmaMemory([]);
    setCoreBlocked([false, false, false, false]);
  }, []);

  const beginCaseStudy = () => {
    resetCase();
    setCasePhase('waiting');
    setWaitingForP1(true);
  };

  // Case 0 (UMA): Add P1 (2 threads)
  const addP1Case0 = () => {
    setWaitingForP1(false);
    setAnimatingThreads(true);
    
    const p1: Process = {
      id: 1,
      name: 'P1',
      threads: [
        { id: 'P1-T1', processId: 1, name: 'T1' },
        { id: 'P1-T2', processId: 1, name: 'T2' }
      ],
      memorySize: 30,
      color: '#3b82f6',
      allocatedNode: 'shared'
    };
    
    setProcesses([p1]);
    setUmaMemory([{ processId: 1, size: 30, color: '#3b82f6' }]);
    
    setTimeout(() => {
      setUmaCores(prev => [
        { id: 'P1-T1', processId: 1, name: 'T1', color: '#3b82f6' },
        { id: 'P1-T2', processId: 1, name: 'T2', color: '#3b82f6' },
        prev[2],
        prev[3]
      ]);
      setAnimatingThreads(false);
      setP1Added(true);
      setWaitingForP2(true);
    }, 600);
  };

  // Case 0 (UMA): Add P2 (2 threads)
  const addP2Case0 = () => {
    setWaitingForP2(false);
    setAnimatingThreads(true);
    
    const p2: Process = {
      id: 2,
      name: 'P2',
      threads: [
        { id: 'P2-T1', processId: 2, name: 'T3' },
        { id: 'P2-T2', processId: 2, name: 'T4' }
      ],
      memorySize: 30,
      color: '#10b981',
      allocatedNode: 'shared'
    };
    
    setProcesses(prev => [...prev, p2]);
    setUmaMemory(prev => [...prev, { processId: 2, size: 30, color: '#10b981' }]);
    
    setTimeout(() => {
      setUmaCores(prev => [
        prev[0],
        prev[1],
        { id: 'P2-T1', processId: 2, name: 'T3', color: '#10b981' },
        { id: 'P2-T2', processId: 2, name: 'T4', color: '#10b981' }
      ]);
      setAnimatingThreads(false);
      setP2Added(true);
      setWaitingForP3(true);
    }, 600);
  };

  // Case 0 (UMA): Add P3 (2 threads) - goes to waiting queue since cores are full
  const addP3Case0 = () => {
    setWaitingForP3(false);
    setAnimatingThreads(true);
    
    const p3: Process = {
      id: 3,
      name: 'P3',
      threads: [
        { id: 'P3-T1', processId: 3, name: 'T5' },
        { id: 'P3-T2', processId: 3, name: 'T6' }
      ],
      memorySize: 30,
      color: '#f59e0b',
      allocatedNode: 'shared'
    };
    
    setProcesses(prev => [...prev, p3]);
    setUmaMemory(prev => [...prev, { processId: 3, size: 30, color: '#f59e0b' }]);
    
    setTimeout(() => {
      setQueue([
        { id: 'P3-T1', processId: 3, name: 'T5', color: '#f59e0b' },
        { id: 'P3-T2', processId: 3, name: 'T6', color: '#f59e0b' }
      ]);
      setAnimatingThreads(false);
      setP3Added(true);
      setCasePhase('decision');
    }, 600);
  };

  // UMA Bus Contention Simulation
  const simulateUMABusContention = useCallback(() => {
    const activeThreads = umaCores.filter((t): t is Thread => t !== null);
    const queuedThreads = queue;
    const totalThreads = activeThreads.length + queuedThreads.length;
    
    if (totalThreads === 0) return;
    
    const newRequests: BusRequest[] = [];
    
    activeThreads.forEach((thread, idx) => {
      if (Math.random() > 0.3) {
        newRequests.push({
          id: `req-${Date.now()}-${idx}`,
          threadId: thread.id,
          processId: thread.processId,
          color: thread.color || '#888'
        });
      }
    });
    
    setBusQueue(prev => {
      const combined = [...prev, ...newRequests];
      const processed = combined.slice(1);
      return processed.slice(0, 10);
    });
    
    const requestsWaiting = busQueue.length + newRequests.length - 1;
    const utilization = Math.min(95, 60 + (requestsWaiting * 10));
    const latency = 10 + (requestsWaiting * 30);
    
    setUmaStats(prev => ({
      busUtilization: utilization,
      busRequestsWaiting: Math.max(0, requestsWaiting),
      avgLatency: latency,
      totalRequests: prev.totalRequests + 1
    }));
    
    setBusOverloaded(requestsWaiting > 3);
    
    setCoreBlocked(prev => 
      prev.map((_, idx) => 
        umaCores[idx] !== null && Math.random() > 0.5 && requestsWaiting > 2
      )
    );
  }, [umaCores, queue, busQueue]);


  // Case 1: Add P1 interactively
  const addP1Case1 = () => {
    setWaitingForP1(false);
    setAnimatingThreads(true);
    
    const p1: Process = {
      id: 1,
      name: 'P1',
      threads: [
        { id: 'T1-0', processId: 1, name: 'T1' },
        { id: 'T1-1', processId: 1, name: 'T2' },
        { id: 'T1-2', processId: 1, name: 'T3' },
        { id: 'T1-3', processId: 1, name: 'T4' }
      ],
      memorySize: 50,
      color: '#3b82f6',
      allocatedNode: 'node0'
    };
    
    setProcesses([p1]);
    
    setTimeout(() => {
      setMemoryBanks(prev => ({
        ...prev,
        node0: [{ processId: 1, size: 50, color: '#3b82f6' }]
      }));
    }, 300);
    
    setTimeout(() => {
      setCores(prev => ({
        ...prev,
        node0: p1.threads.map(t => ({ ...t, color: '#3b82f6' }))
      }));
      setAnimatingThreads(false);
      setP1Added(true);
      setCasePhase('decision');
    }, 800);
  };

  // Case 2: Add P1 interactively (fills Node 0)
  const addP1Case2 = () => {
    setWaitingForP1(false);
    setAnimatingThreads(true);
    
    const p1: Process = {
      id: 1,
      name: 'P1',
      threads: [
        { id: 'T1-0', processId: 1, name: 'T1' },
        { id: 'T1-1', processId: 1, name: 'T2' },
        { id: 'T1-2', processId: 1, name: 'T3' },
        { id: 'T1-3', processId: 1, name: 'T4' }
      ],
      memorySize: 50,
      color: '#3b82f6',
      allocatedNode: 'node0'
    };
    
    setProcesses([p1]);
    setMemoryBanks(prev => ({
      ...prev,
      node0: [{ processId: 1, size: 50, color: '#3b82f6' }]
    }));
    
    setTimeout(() => {
      setCores(prev => ({
        ...prev,
        node0: p1.threads.map(t => ({ ...t, color: '#3b82f6' }))
      }));
      setAnimatingThreads(false);
      setP1Added(true);
      setWaitingForP2(true);
    }, 800);
  };

  // Case 2: Add P2 - triggers policy decision
  const addP2Case2 = () => {
    setWaitingForP2(false);
    setP2Added(true);
    setCasePhase('policy-decision');
    setShowPolicyDecision(true);
  };

  // Case 2: Choose First-Touch Policy (Option A)
  const chooseFirstTouchPolicy = () => {
    setCase2Policy('first-touch');
    setShowPolicyDecision(false);
    setAnimatingThreads(true);
    
    const p2: Process = {
      id: 2,
      name: 'P2',
      threads: [
        { id: 'T2-0', processId: 2, name: 'T5' },
        { id: 'T2-1', processId: 2, name: 'T6' },
        { id: 'T2-2', processId: 2, name: 'T7' },
        { id: 'T2-3', processId: 2, name: 'T8' }
      ],
      memorySize: 50,
      color: '#10b981',
      allocatedNode: 'node0'
    };
    
    setProcesses(prev => [...prev, p2]);
    
    setMemoryBanks(prev => ({
      ...prev,
      node0: [...prev.node0, { processId: 2, size: 50, color: '#10b981' }]
    }));
    
    setTimeout(() => {
      setQueue(p2.threads.map(t => ({ ...t, color: '#10b981' })));
      setAnimatingThreads(false);
      setCasePhase('decision');
    }, 800);
  };

  // Case 2: Choose Immediate Placement Policy (Option B)
  const chooseImmediatePlacementPolicy = () => {
    setCase2Policy('immediate');
    setShowPolicyDecision(false);
    setAnimatingThreads(true);
    
    const p2: Process = {
      id: 2,
      name: 'P2',
      threads: [
        { id: 'T2-0', processId: 2, name: 'T5' },
        { id: 'T2-1', processId: 2, name: 'T6' },
        { id: 'T2-2', processId: 2, name: 'T7' },
        { id: 'T2-3', processId: 2, name: 'T8' }
      ],
      memorySize: 50,
      color: '#10b981',
      allocatedNode: 'node1'
    };
    
    setProcesses(prev => [...prev, p2]);
    
    setMemoryBanks(prev => ({
      ...prev,
      node1: [{ processId: 2, size: 50, color: '#10b981' }]
    }));
    
    setTimeout(() => {
      setCores(prev => ({
        ...prev,
        node1: p2.threads.map(t => ({ ...t, color: '#10b981' }))
      }));
      setAnimatingThreads(false);
      setCasePhase('decision');
    }, 800);
  };

  // Case 2: Try the other policy
  const tryOtherPolicy = () => {
    const previousPolicy = case2Policy;
    resetCase();
    setCasePhase('waiting');
    setWaitingForP1(true);
    setShowComparisonTable(previousPolicy !== null);
  };

  // Case 3: Setup
  const setupCase3 = () => {
    resetCase();
    setCasePhase('setup');
    
    const p1: Process = {
      id: 1,
      name: 'P1',
      threads: [
        { id: 'T1-0', processId: 1, name: 'T1' },
        { id: 'T1-1', processId: 1, name: 'T2' },
        { id: 'T1-2', processId: 1, name: 'T3' },
        { id: 'T1-3', processId: 1, name: 'T4' }
      ],
      memorySize: 50,
      color: '#3b82f6',
      allocatedNode: 'node0'
    };
    
    const p2: Process = {
      id: 2,
      name: 'P2',
      threads: [
        { id: 'T2-0', processId: 2, name: 'T5' },
        { id: 'T2-1', processId: 2, name: 'T6' },
        { id: 'T2-2', processId: 2, name: 'T7' },
        { id: 'T2-3', processId: 2, name: 'T8' }
      ],
      memorySize: 50,
      color: '#10b981',
      allocatedNode: 'node0'
    };
    
    setProcesses([p1, p2]);
    setCores(prev => ({
      ...prev,
      node0: p1.threads.map(t => ({ ...t, color: '#3b82f6' }))
    }));
    setMemoryBanks({
      node0: [
        { processId: 1, size: 50, color: '#3b82f6' },
        { processId: 2, size: 50, color: '#10b981' }
      ],
      node1: []
    });
    
    setTimeout(() => {
      setQueue(p2.threads.map(t => ({ ...t, color: '#10b981' })));
      setShowDecision(true);
    }, 1000);
  };

  // Case 3: Animate moving threads to Node 1
  const moveThreadsToNode1Case3 = () => {
    setShowDecision(false);
    setAnimatingThreads(true);
    
    setTimeout(() => {
      setQueue([]);
    }, 300);
    
    setTimeout(() => {
      setBridgeTraffic(80);
    }, 600);
    
    setTimeout(() => {
      const p2 = processes.find(p => p.id === 2);
      if (p2) {
        setCores(prev => ({
          ...prev,
          node1: p2.threads.map(t => ({ ...t, color: '#10b981' }))
        }));
      }
      setBridgeTraffic(20);
      setAnimatingThreads(false);
      setCasePhase('decision');
    }, 1200);
  };

  // Case 4: Setup with remote access counter
  const setupCase4 = () => {
    resetCase();
    setCasePhase('setup');
    
    const p1: Process = {
      id: 1,
      name: 'P1',
      threads: [
        { id: 'T1-0', processId: 1, name: 'T1' },
        { id: 'T1-1', processId: 1, name: 'T2' },
        { id: 'T1-2', processId: 1, name: 'T3' },
        { id: 'T1-3', processId: 1, name: 'T4' }
      ],
      memorySize: 50,
      color: '#3b82f6',
      allocatedNode: 'node0'
    };
    
    const p2: Process = {
      id: 2,
      name: 'P2',
      threads: [
        { id: 'T2-0', processId: 2, name: 'T5' },
        { id: 'T2-1', processId: 2, name: 'T6' },
        { id: 'T2-2', processId: 2, name: 'T7' },
        { id: 'T2-3', processId: 2, name: 'T8' }
      ],
      memorySize: 50,
      color: '#10b981',
      allocatedNode: 'node0'
    };
    
    setProcesses([p1, p2]);
    setCores({
      node0: p1.threads.map(t => ({ ...t, color: '#3b82f6' })),
      node1: p2.threads.map(t => ({ ...t, color: '#10b981' }))
    });
    setMemoryBanks({
      node0: [
        { processId: 1, size: 50, color: '#3b82f6' },
        { processId: 2, size: 50, color: '#10b981' }
      ],
      node1: []
    });
    
    setTimeout(() => {
      setCasePhase('decision');
    }, 1000);
  };

  // ========== CASE 5: Global NUMA Optimizer (NEW COMPREHENSIVE IMPLEMENTATION) ==========
  
  // Case 5: Begin - Show topology first
  const beginCase5 = () => {
    resetCase();
    setCase5Phase('topology');
  };

  // Case 5: Proceed to P1 phase
  const proceedToP1Case5 = () => {
    setCase5Phase('p1');
  };

  // Case 5: Add P1 (Memory-Intensive, In-Memory Database, 2 threads, 40 MB)
  const addP1Case5 = () => {
    setAnimatingThreads(true);
    
    const p1: Process = {
      id: 1,
      name: 'P1',
      label: 'In-Memory Database',
      threads: [
        { id: 'T1-0', processId: 1, name: 'T1' },
        { id: 'T1-1', processId: 1, name: 'T2' }
      ],
      memorySize: 40,
      color: '#3b82f6',
      allocatedNode: 'node0',
      type: 'memory-heavy'
    };
    
    setProcesses([p1]);
    setMemoryBanks(prev => ({
      ...prev,
      node0: [{ processId: 1, size: 40, color: '#3b82f6' }]
    }));
    
    setTimeout(() => {
      setCores(prev => ({
        ...prev,
        node0: [
          { id: 'T1-0', processId: 1, name: 'T1', color: '#3b82f6' },
          { id: 'T1-1', processId: 1, name: 'T2', color: '#3b82f6' },
          null,
          null
        ]
      }));
      setAnimatingThreads(false);
      setP1Added(true);
      setCase5Phase('p2');
    }, 800);
  };

  // Case 5: Add P2 (CPU-Intensive, Video Encoder, 4 threads, 30 MB)
  const addP2Case5 = () => {
    setAnimatingThreads(true);
    
    const p2: Process = {
      id: 2,
      name: 'P2',
      label: 'Video Encoder',
      threads: [
        { id: 'T2-0', processId: 2, name: 'T3' },
        { id: 'T2-1', processId: 2, name: 'T4' },
        { id: 'T2-2', processId: 2, name: 'T5' },
        { id: 'T2-3', processId: 2, name: 'T6' }
      ],
      memorySize: 30,
      color: '#10b981',
      allocatedNode: 'node0',
      type: 'cpu-heavy'
    };
    
    setProcesses(prev => [...prev, p2]);
    setMemoryBanks(prev => ({
      ...prev,
      node0: [...prev.node0, { processId: 2, size: 30, color: '#10b981' }]
    }));
    
    setTimeout(() => {
      // 2 threads on Node 0 (fills remaining cores), 2 in queue
      setCores(prev => ({
        ...prev,
        node0: [
          prev.node0[0],
          prev.node0[1],
          { id: 'T2-0', processId: 2, name: 'T3', color: '#10b981' },
          { id: 'T2-1', processId: 2, name: 'T4', color: '#10b981' }
        ]
      }));
      setQueue([
        { id: 'T2-2', processId: 2, name: 'T5', color: '#10b981' },
        { id: 'T2-3', processId: 2, name: 'T6', color: '#10b981' }
      ]);
      setAnimatingThreads(false);
      setP2Added(true);
      setCase5Phase('p3');
    }, 800);
  };

  // Case 5: Add P3 (Memory-Intensive, Analytics Engine, 3 threads, 35 MB)
  const addP3Case5 = () => {
    setAnimatingThreads(true);
    
    const p3: Process = {
      id: 3,
      name: 'P3',
      label: 'Analytics Engine',
      threads: [
        { id: 'T3-0', processId: 3, name: 'T7' },
        { id: 'T3-1', processId: 3, name: 'T8' },
        { id: 'T3-2', processId: 3, name: 'T9' }
      ],
      memorySize: 35,
      color: '#f59e0b',
      allocatedNode: 'node1',
      type: 'memory-heavy'
    };
    
    setProcesses(prev => [...prev, p3]);
    // P3 goes to Node 1 because Node 0 has 70MB used (40+30), not enough for 35MB
    setMemoryBanks(prev => ({
      ...prev,
      node1: [{ processId: 3, size: 35, color: '#f59e0b' }]
    }));
    
    setTimeout(() => {
      setCores(prev => ({
        ...prev,
        node1: [
          { id: 'T3-0', processId: 3, name: 'T7', color: '#f59e0b' },
          { id: 'T3-1', processId: 3, name: 'T8', color: '#f59e0b' },
          { id: 'T3-2', processId: 3, name: 'T9', color: '#f59e0b' },
          null // One idle core
        ]
      }));
      setAnimatingThreads(false);
      setP3Added(true);
      setCase5Phase('decision');
      setShowCase5Decision(true);
    }, 800);
  };

  // Case 5: Execute OS Decision - Move P2 queued threads to Node 1
  const executeCase5Decision = () => {
    setShowCase5Decision(false);
    setAnimatingThreads(true);
    
    setTimeout(() => {
      setQueue([]);
      setBridgeTraffic(60);
    }, 300);
    
    setTimeout(() => {
      // Move P2 queued threads to Node 1's remaining core (time-sliced with existing)
      setCores(prev => ({
        ...prev,
        node1: [
          prev.node1[0], // P3 T7
          prev.node1[1], // P3 T8
          prev.node1[2], // P3 T9
          { id: 'T2-2', processId: 2, name: 'T5', color: '#10b981' } // First queued P2 thread
        ]
      }));
      // One P2 thread goes to run queue (time-sliced)
      setRunQueue([{ id: 'T2-3', processId: 2, name: 'T6', color: '#10b981' }]);
      setBridgeTraffic(30);
      setAnimatingThreads(false);
      setCase5Phase('running');
    }, 800);
  };

  // Case 5: Start running simulation
  const startCase5Simulation = () => {
    setIsRunning(true);
  };

  // Case 5: Perform migration after threshold reached
  const performCase5Migration = () => {
    if (case5NoMigration) return;

    setIsRunning(false);
    setMigrationInProgress(true);
    setMigrationProgress(0);
    
    const migrationInterval = setInterval(() => {
      setMigrationProgress(prev => {
        if (prev >= 100) {
          clearInterval(migrationInterval);
          setTimeout(() => {
            completeMigrationCase5();
          }, 800);
          return 100;
        }
        return prev + 5;
      });
    }, 400);
  };

  // Case 5: Complete migration and rebalance
  const completeMigrationCase5 = () => {
    setMigrationInProgress(false);
    setCase5MigrationTriggered(true);
    setCase5PostMigration(true);
    
    // Move P2 memory from Node 0 to Node 1
    setMemoryBanks(prev => ({
      node0: prev.node0.filter(m => m.processId !== 2),
      node1: [...prev.node1, { processId: 2, size: 30, color: '#10b981' }]
    }));
    
    // Update P2's allocated node
    setProcesses(prev => prev.map(p => 
      p.id === 2 ? { ...p, allocatedNode: 'node1' } : p
    ));
    
    // Move remaining P2 threads from Node 0 to Node 1 (full rebalance)
    setTimeout(() => {
      setCores(prev => ({
        node0: [
          prev.node0[0], // P1 T1
          prev.node0[1], // P1 T2
          null,
          null
        ],
        node1: [
          prev.node1[0], // P3 T7
          prev.node1[1], // P3 T8
          prev.node1[2], // P3 T9
          { id: 'T2-0', processId: 2, name: 'T3', color: '#10b981' }
        ]
      }));
      
      // Move other P2 threads to run queue
      setRunQueue([
        { id: 'T2-1', processId: 2, name: 'T4', color: '#10b981' },
        { id: 'T2-2', processId: 2, name: 'T5', color: '#10b981' },
        { id: 'T2-3', processId: 2, name: 'T6', color: '#10b981' }
      ]);
      
      setBridgeTraffic(10);
      remoteAccessCount.current = 0;
      
      // Resume simulation briefly then show result
      setIsRunning(true);
      setTimeout(() => {
        showCase5Result();
      }, 3000);
    }, 500);
  };

  // Case 5: Show final result
  const showCase5Result = () => {
    setIsRunning(false);
    setCase5Phase('result');
    
    const result: ResultData = {
  title: "✅ Global NUMA Optimizer – Workload-Aware Success",
  summary:
    "CPU-intensive workload was allowed to run with remote access. Memory-intensive workloads preserved perfect locality.",

  details: [
    { label: "P1 (Memory-Intensive)", value: "100% Local", color: "text-green-400" },
    { label: "P2 (CPU-Intensive)", value: "48% Remote (Accepted)", color: "text-yellow-400" },
    { label: "P3 (Memory-Intensive)", value: "100% Local", color: "text-green-400" },
    { label: "Migrations", value: "0", color: "text-blue-400" }
  ],

  conclusion:
    "The optimizer avoided unnecessary migration. CPU-intensive workloads tolerate remote access, while memory-intensive workloads require strict locality. This trade-off improves overall system performance."
};

    setResultData(result);
    setCasePhase('result');
  };

  const startSimulation = () => {
    setCasePhase('running');
    setIsRunning(true);
  };

  const simulateMemoryAccess = useCallback(() => {
    // Case 0 (UMA): Use UMA bus contention simulation
    if (currentCase === 0) {
      simulateUMABusContention();
      return;
    }
    
    // Case 2: Handle based on selected policy
    if (currentCase === 2) {
      if (case2Policy === 'first-touch') {
        const p1Threads = cores.node0
          .map((t, i) => t ? { ...t, node: 'node0', coreIndex: i } : null)
          .filter((t): t is Thread & { node: string; coreIndex: number } => t !== null && t.processId === 1);
        
        if (queue.length > 0) {
          queueTimeCounter.current += queue.length;
          setStats(prev => ({ ...prev, queueTime: queueTimeCounter.current }));
        }
        
        p1Threads.forEach(thread => {
          setStats(prev => ({
            ...prev,
            localAccess: prev.localAccess + 1
          }));

          const flashId = Math.random();
          setFlashEvents(prev => [...prev, {
            id: flashId,
            node: 'node0',
            coreIndex: thread.coreIndex,
            isLocal: true
          }]);

          setTimeout(() => {
            setFlashEvents(prev => prev.filter(f => f.id !== flashId));
          }, 300);
        });
        
        return;
      } else if (case2Policy === 'immediate') {
        const allThreads = [
          ...cores.node0.map((t, i) => t ? { ...t, node: 'node0', coreIndex: i } : null),
          ...cores.node1.map((t, i) => t ? { ...t, node: 'node1', coreIndex: i } : null)
        ].filter((t): t is Thread & { node: string; coreIndex: number } => t !== null);

        allThreads.forEach(thread => {
          const process = processes.find(p => p.id === thread.processId);
          if (!process) return;

          const isLocal = thread.node === process.allocatedNode;
          
          setStats(prev => ({
            ...prev,
            localAccess: isLocal ? prev.localAccess + 1 : prev.localAccess,
            remoteAccess: !isLocal ? prev.remoteAccess + 1 : prev.remoteAccess
          }));

          const flashId = Math.random();
          setFlashEvents(prev => [...prev, {
            id: flashId,
            node: thread.node,
            coreIndex: thread.coreIndex,
            isLocal
          }]);

          setTimeout(() => {
            setFlashEvents(prev => prev.filter(f => f.id !== flashId));
          }, 300);
        });
        
        return;
      }
    }
    
    // Case 5: Special handling for Global NUMA Optimizer
    if (currentCase === 5 && case5Phase === 'running') {
      timeSliceCounter.current += 1;
      case5ObservationCounter.current += 1;

      // Time-slice rotation for Node 1 threads
      if (runQueue.length > 0 && timeSliceCounter.current % 3 === 0) {
        const node1Threads = cores.node1.filter((t): t is Thread => t !== null);
        const allNode1Runnable = [...node1Threads, ...runQueue];
        const rotated = [...allNode1Runnable.slice(1), allNode1Runnable[0]];
        
        setCores(prev => ({
          ...prev,
          node1: rotated.slice(0, 4) as (Thread | null)[]
        }));
        setRunQueue(rotated.slice(4));
      }
      
      // Simulate memory access
      const allThreads = [
        ...cores.node0.map((t, i) => t ? { ...t, node: 'node0', coreIndex: i } : null),
        ...cores.node1.map((t, i) => t ? { ...t, node: 'node1', coreIndex: i } : null)
      ].filter((t): t is Thread & { node: string; coreIndex: number } => t !== null);
      
      allThreads.forEach(thread => {
        const process = processes.find(p => p.id === thread.processId);
        if (!process) return;
        
        const isLocal = thread.node === process.allocatedNode;
        
        setStats(prev => ({
          ...prev,
          localAccess: isLocal ? prev.localAccess + 1 : prev.localAccess,
          remoteAccess: !isLocal ? prev.remoteAccess + 1 : prev.remoteAccess
        }));
        
        if (!isLocal) {
          remoteAccessCount.current += 1;
          setBridgeTraffic(prev => Math.min(prev + 10, 90));
        }
        
        const flashId = Math.random();
        setFlashEvents(prev => [...prev, {
          id: flashId,
          node: thread.node,
          coreIndex: thread.coreIndex,
          isLocal
        }]);
        
        setTimeout(() => {
          setFlashEvents(prev => prev.filter(f => f.id !== flashId));
        }, 300);
      });
      
      // Check migration threshold for P2 (CPU-intensive)
      // Case 5: CPU-intensive workload → analyze but DO NOT migrate
if (
  !case5MigrationTriggered &&
  remoteAccessCount.current >= remoteAccessThreshold
) {
  setIsRunning(false);
  setCase5MigrationTriggered(true);
  setShowCase5Analysis(true);
}
// ✅ FINALIZE CASE 5 WHEN WE DECIDE NOT TO MIGRATE
if (
  case5NoMigration &&
  case5ObservationCounter.current >= 25 // ~10 seconds
) {
  setIsRunning(false);
  showCase5Result(); // 🔥 THIS WAS MISSING
  return;
}

      
      return;
    }
    
    // Default simulation logic for other cases
    if (currentCase === 4 || currentCase === 3) {
      // Time-slice rotation for run queue
      if (runQueue.length > 0) {
        timeSliceCounter.current += 1;
        
        if (timeSliceCounter.current % 3 === 0) {
          const allNode1Threads = [
            ...cores.node1.filter((t): t is Thread => t !== null),
            ...runQueue
          ];
          
          const rotated = [...allNode1Threads.slice(1), allNode1Threads[0]];
          
          setCores(prev => ({
            ...prev,
            node1: rotated.slice(0, 4) as (Thread | null)[]
          }));
          setRunQueue(rotated.slice(4));
        }
      }
    }
    
    const allThreads = [
      ...cores.node0.map((t, i) => t ? { ...t, node: 'node0', coreIndex: i } : null),
      ...cores.node1.map((t, i) => t ? { ...t, node: 'node1', coreIndex: i } : null)
    ].filter((t): t is Thread & { node: string; coreIndex: number } => t !== null);

    if (allThreads.length === 0) return;

    allThreads.forEach(thread => {
      const process = processes.find(p => p.id === thread.processId);
      if (!process) return;

      const threadNode = thread.node;
      const memoryNode = process.allocatedNode;
      const isLocal = threadNode === memoryNode;

      setStats(prev => ({
        ...prev,
        localAccess: isLocal ? prev.localAccess + 1 : prev.localAccess,
        remoteAccess: !isLocal ? prev.remoteAccess + 1 : prev.remoteAccess
      }));

      if (!isLocal) {
        remoteAccessCount.current += 1;
        setBridgeTraffic(prev => Math.min(prev + 15, 100));
      } else {
        setBridgeTraffic(prev => Math.max(prev - 3, 0));
      }

      const flashId = Math.random();
      setFlashEvents(prev => [...prev, {
        id: flashId,
        node: threadNode,
        coreIndex: thread.coreIndex,
        isLocal
      }]);

      setTimeout(() => {
        setFlashEvents(prev => prev.filter(f => f.id !== flashId));
      }, 300);
    });

    // Case 4: Trigger migration after threshold
    if (currentCase === 4 && !migrationInProgress) {
      if (remoteAccessCount.current >= remoteAccessThreshold) {
        triggerMigration();
      }
    }
  }, [currentCase, case2Policy, case5Phase, case5MigrationTriggered, cores, queue, processes, simulateUMABusContention, runQueue, remoteAccessThreshold, migrationInProgress]);

  const triggerMigration = () => {
    setMigrationInProgress(true);
    setMigrationProgress(0);
    
    const migrationInterval = setInterval(() => {
      setMigrationProgress(prev => {
        if (prev >= 100) {
          clearInterval(migrationInterval);
          completeMigration();
          return 100;
        }
        return prev + 5;
      });
    }, 100);
  };

  const completeMigration = () => {
    // Move P2's memory from Node 0 to Node 1
    setMemoryBanks(prev => ({
      node0: prev.node0.filter(m => m.processId !== 2),
      node1: [...prev.node1, { processId: 2, size: 50, color: '#10b981' }]
    }));
    
    // Update process
    setProcesses(prev => prev.map(p => 
      p.id === 2 ? { ...p, allocatedNode: 'node1' } : p
    ));
    
    setMigrationInProgress(false);
    setBridgeTraffic(10);
    remoteAccessCount.current = 0;
    
    // Continue simulation with local access
    setTimeout(() => {
      showResultScreen();
    }, 2000);
  };

  const showResultScreen = () => {
    setIsRunning(false);
    const localPercent = stats.localAccess + stats.remoteAccess > 0
      ? ((stats.localAccess / (stats.localAccess + stats.remoteAccess)) * 100).toFixed(1)
      : '0';
    
    let result: ResultData;
    
    switch (currentCase) {
      case 0:
        result = {
          title: "🚌 UMA Bus Contention Demonstrated",
          summary: `All memory requests compete for ONE bus. Average latency: ${umaStats.avgLatency}ns`,
          details: [
            { label: "Bus Utilization", value: `${umaStats.busUtilization.toFixed(0)}%`, color: "text-red-400" },
            { label: "Peak Wait Queue", value: `${Math.max(3, umaStats.busRequestsWaiting)} requests`, color: "text-yellow-400" },
            { label: "Avg Latency", value: `${umaStats.avgLatency}ns`, color: "text-red-400" },
            { label: "Total Requests", value: umaStats.totalRequests.toString(), color: "text-blue-400" }
          ],
          conclusion: "This is why NUMA exists! With a single bus, adding more cores makes contention WORSE. NUMA solves this by giving each node its own memory controller and bus."
        };
        break;
      case 1:
        result = {
          title: "✅ Perfect NUMA Locality",
          summary: `All ${stats.localAccess} accesses were local. 100% locality achieved!`,
          details: [
            { label: "Local Access", value: stats.localAccess.toString(), color: "text-green-400" },
            { label: "Remote Access", value: "0", color: "text-green-400" },
            { label: "Locality Rate", value: "100%", color: "text-green-400" },
            { label: "Avg Latency", value: "10ns", color: "text-green-400" }
          ],
          conclusion: "This is the ideal scenario: all threads access local memory. This is what NUMA-aware schedulers aim for."
        };
        break;
      case 2:
        if (case2Policy === 'first-touch') {
          result = {
            title: "⏳ First-Touch Policy Result",
            summary: "P2 remained blocked while Node 1 sat idle. CPU utilization was only 50%.",
            details: [
              { label: "P1 Local Access", value: stats.localAccess.toString(), color: "text-green-400" },
              { label: "P2 Status", value: "BLOCKED", color: "text-red-400" },
              { label: "CPU Utilization", value: "50%", color: "text-yellow-400" },
              { label: "Node 1 Status", value: "IDLE", color: "text-gray-400" }
            ],
            conclusion: "⚠️ PROBLEM: This policy wastes 50% of CPU resources while P2 waits for Node 0 cores to free up. Real-world incident: Early MySQL clusters (2010) had this issue on 4-socket AMD Opteron systems. Fixed by using numactl --interleave."
          };
        } else {
          result = {
            title: "✅ Immediate Placement Result",
            summary: "Both processes run with perfect locality. 100% CPU utilization achieved!",
            details: [
              { label: "P1 Locality", value: "100%", color: "text-green-400" },
              { label: "P2 Locality", value: "100%", color: "text-green-400" },
              { label: "CPU Utilization", value: "100%", color: "text-green-400" },
              { label: "Queue Time", value: "0", color: "text-green-400" }
            ],
            conclusion: "✅ OPTIMAL: This is what modern NUMA-aware OS does! Linux 3.8+ uses 'Balance on Fork' by default. PostgreSQL 12+ uses this approach, achieving 2x better performance vs single-node binding on 2-socket Intel Xeon servers."
          };
        }
        setCase2SimulationComplete(true);
        break;
      case 3:
        result = {
          title: "📊 Throughput vs Latency Trade-off",
          summary: `Chose execution speed over locality. ${localPercent}% local access achieved.`,
          details: [
            { label: "Local Access", value: stats.localAccess.toString(), color: "text-green-400" },
            { label: "Remote Access", value: stats.remoteAccess.toString(), color: "text-red-400" },
            { label: "Locality Rate", value: `${localPercent}%`, color: stats.localAccess > stats.remoteAccess ? "text-green-400" : "text-red-400" },
            { label: "Throughput", value: "High", color: "text-blue-400" }
          ],
          conclusion: "No migration means consistent but potentially high latency. This approach is used when migration costs outweigh benefits (e.g., short-lived processes)."
        };
        break;
      case 4:
        result = {
          title: "🔄 Migration Successful",
          summary: "Memory migrated after detecting high remote access. Now enjoying local performance!",
          details: [
            { label: "Pre-Migration", value: `${stats.remoteAccess} remote`, color: "text-red-400" },
            { label: "Post-Migration", value: "All local", color: "text-green-400" },
            { label: "Migration Cost", value: "~2 seconds", color: "text-yellow-400" },
            { label: "Future Latency", value: "10ns (local)", color: "text-green-400" }
          ],
          conclusion: "Automatic page migration trades short-term cost for long-term benefit. Linux's AutoNUMA does this transparently. Best for long-running, memory-intensive workloads."
        };
        break;
      default:
        result = {
          title: "Simulation Complete",
          summary: "Review the statistics below.",
          details: [],
          conclusion: ""
        };
    }
    
    setResultData(result);
    setCasePhase('result');
  };

  // Animation loop
  useEffect(() => {
    if (isRunning) {
      animationRef.current = setInterval(() => {
        simulateMemoryAccess();
      }, 400);
    } else if (animationRef.current) {
      clearInterval(animationRef.current);
    }

    return () => {
      if (animationRef.current) {
        clearInterval(animationRef.current);
      }
    };
  }, [isRunning, simulateMemoryAccess]);

  // Calculate average latency
  useEffect(() => {
    const total = stats.localAccess + stats.remoteAccess;
    if (total > 0) {
      const avgLat = (stats.localAccess * 10 + stats.remoteAccess * 100) / total;
      setStats(prev => ({ ...prev, avgLatency: avgLat }));
    }
  }, [stats.localAccess, stats.remoteAccess]);

  const renderCore = (thread: Thread | null, node: string, index: number) => {
    const flash = flashEvents.find(f => f.node === node && f.coreIndex === index);
    const flashColor = flash ? (flash.isLocal ? 'bg-green-400' : 'bg-red-400') : '';
    
    const isIdleNode1 = currentCase === 2 && case2Policy === 'first-touch' && node === 'node1' && !thread;
    
    return (
      <div 
        key={index}
        className={`w-16 h-16 border-2 rounded-lg flex flex-col items-center justify-center text-xs font-bold transition-all duration-300 ${
          thread 
            ? `${flashColor || 'bg-opacity-20'} border-gray-600` 
            : isIdleNode1 
              ? 'border-dashed border-yellow-500 bg-yellow-900/20 animate-pulse'
              : 'border-dashed border-gray-600 bg-gray-800'
        } ${animatingThreads ? 'animate-pulse' : ''}`}
        style={thread ? { 
          backgroundColor: flashColor ? undefined : thread.color + '33', 
          borderColor: thread.color 
        } : {}}
      >
        {thread ? (
          <>
            <div>{thread.name}</div>
            <div className="text-[10px] opacity-70">P{thread.processId}</div>
          </>
        ) : isIdleNode1 ? (
          <span className="text-yellow-400 text-[10px]">IDLE</span>
        ) : '—'}
      </div>
    );
  };

  const renderMemoryBank = (node: 'node0' | 'node1') => {
    const memories = memoryBanks[node];
    const totalSize = memories.reduce((sum, m) => sum + m.size, 0);
    const maxSize = 100;
    
    return (
      <div className="w-full h-10 bg-gray-800 rounded-lg border-2 border-gray-600 overflow-hidden flex relative">
        {memories.map((mem, i) => (
          <div
            key={i}
            className="h-full flex items-center justify-center text-xs font-bold transition-all duration-500"
            style={{
              width: `${(mem.size / maxSize) * 100}%`,
              backgroundColor: mem.color,
              opacity: 0.8
            }}
          >
            P{mem.processId}
            <span className="text-[10px] ml-1">({mem.size}MB)</span>
          </div>
        ))}
        {totalSize < maxSize && (
          <div
            className="h-full bg-gray-700 flex items-center justify-center text-[10px] text-gray-500"
            style={{ width: `${((maxSize - totalSize) / maxSize) * 100}%` }}
          >
            Free
          </div>
        )}
      </div>
    );
  };

  const getExplanationText = () => {
    if (casePhase === 'intro') {
      return cases[currentCase].description;
    }
    
    // Case 0 (UMA)
    if (currentCase === 0) {
      if (casePhase === 'waiting') {
        if (waitingForP1) return "👆 Click 'Add Process P1 (2 threads)' to start adding processes.";
        if (waitingForP2) return "✅ P1 running. Click 'Add Process P2 (2 threads)' — cores filling up!";
        if (waitingForP3) return "⚠️ All 4 cores now busy! Click 'Add Process P3 (2 threads)' — these will wait in queue.";
      }
      if (animatingThreads) return "⚙️ Allocating memory and placing threads...";
      if (casePhase === 'decision') return "✅ All processes ready. 6 threads competing for one memory bus. Click 'Start Simulation' to see bus contention!";
      if (casePhase === 'running') return "⚠️ All cores are waiting! The shared bus is the bottleneck. Watch the Bus Contention Queue fill up!";
    }
    
    // Case 1 (Perfect World)
    if (currentCase === 1) {
      if (casePhase === 'waiting' && waitingForP1) return "👆 Click 'Add Process P1' to allocate memory and spawn threads on Node 0.";
      if (animatingThreads) return "⚙️ Allocating memory and placing threads...";
      if (casePhase === 'decision') return "✅ Memory allocated to Node 0. Threads placed on Node 0 cores. Perfect locality!";
      if (casePhase === 'running') return "🟢 All threads accessing LOCAL memory. Every access is fast (10ns). This is the ideal scenario!";
    }
    
    // Case 2 (Memory Allocation Policies)
    if (currentCase === 2) {
      if (casePhase === 'waiting') {
        if (waitingForP1) return "👆 Click 'Add Process P1' to fill all 4 cores on Node 0.";
        if (waitingForP2) return "✅ P1 is running on Node 0 (all cores occupied). Click 'Add Process P2' to see the policy decision.";
      }
      if (casePhase === 'policy-decision') return "🤔 OS Decision Point: Where should P2's memory be allocated?";
      if (animatingThreads) return "⚙️ Allocating memory based on chosen policy...";
      if (casePhase === 'decision') {
        if (case2Policy === 'first-touch') {
          return "🚫 First-Touch Policy: P2 threads BLOCKED in queue. Memory allocated to Node 0, but no cores available. Node 1 sits completely IDLE!";
        } else {
          return "✅ Immediate Placement: P2 running on Node 1 with local memory! Both processes have 100% locality.";
        }
      }
      if (casePhase === 'running') {
        if (case2Policy === 'first-touch') {
          return "🔵 P1 running with 100% local access. 🟠 P2 BLOCKED — waiting for Node 0 cores while Node 1 sits idle!";
        } else {
          return "🔵 P1 → Node 0 (local) | 🟢 P2 → Node 1 (local) — Both processes running with perfect locality!";
        }
      }
    }
    
    // Case 3 (Throughput-First)
    if (currentCase === 3) {
      if (casePhase === 'setup') return "🔧 Setting up: P1 on Node 0, P2 waiting to be scheduled...";
      if (showDecision) return "🤔 OS Decision: Where should P2's threads run?";
      if (animatingThreads) return "⚙️ Moving threads to Node 1 for immediate execution...";
      if (casePhase === 'decision') return "⚡ P2 threads now running on Node 1, but memory is on Node 0 (remote access). Prioritizing throughput!";
      if (casePhase === 'running') return "🔴 P2 threads on Node 1 accessing memory on Node 0 — HIGH REMOTE ACCESS! But CPU utilization is maximized.";
    }
    
    // Case 4 (Migration Event)
    if (currentCase === 4) {
      if (casePhase === 'setup') return "🔧 Setting up: Both processes running, P2 has remote access...";
      if (casePhase === 'decision') return "⚠️ P2 on Node 1 accessing memory on Node 0. Remote access counter starting...";
      if (casePhase === 'running') {
        if (migrationInProgress) {
          return "📦 MIGRATING: Moving P2's memory pages from Node 0 → Node 1. This has a cost but improves future performance!";
        }
        return `🔴 Detecting remote access pattern... (${remoteAccessCount.current}/${remoteAccessThreshold} threshold)`;
      }
    }
    
    // Case 5 (Global NUMA Optimizer)
    if (currentCase === 5) {
      if (case5Phase === 'topology') return "📊 Review the system topology before we begin adding processes.";
      if (case5Phase === 'p1') return "First, let's add a memory-intensive process (In-Memory Database).";
      if (case5Phase === 'p2') return "Next, add a CPU-intensive process (Video Encoder) — notice it will fill Node 0.";
      if (case5Phase === 'p3') return "Finally, add another memory-intensive process (Analytics Engine) — it will go to Node 1.";
      if (showCase5Decision) return "🧠 The Global NUMA Optimizer must now decide: where should the queued P2 threads run?";
      if (case5Phase === 'running') {
        if (migrationInProgress) return "📦 MIGRATING: Cost-benefit analysis justified moving P2 to Node 1!";
        if (case5PostMigration) return "✅ Post-migration: All processes now have 100% local access!";
        return `⚙️ Running... P2 remote access tolerated (${remoteAccessCount.current}/${remoteAccessThreshold})`;

      }
    }
    
    return "Select a case and click 'Begin Case Study' to start.";
  };

  const localAccessPercent = stats.localAccess + stats.remoteAccess > 0
    ? ((stats.localAccess / (stats.localAccess + stats.remoteAccess)) * 100).toFixed(1)
    : '0.0';

  // Interactive buttons for each case
  const renderInteractiveButtons = () => {
    // Case 0 (UMA): Sequential process addition
    if (currentCase === 0 && casePhase === 'waiting') {
      if (waitingForP1) {
        return (
          <button
            onClick={addP1Case0}
            disabled={animatingThreads}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg font-bold transition disabled:opacity-50 text-sm"
          >
            <Plus size={16} />
            Add P1 (2 threads)
          </button>
        );
      }
      if (waitingForP2 && p1Added) {
        return (
          <button
            onClick={addP2Case0}
            disabled={animatingThreads}
            className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 rounded-lg font-bold transition disabled:opacity-50 text-sm"
          >
            <Plus size={16} />
            Add P2 (2 threads)
          </button>
        );
      }
      if (waitingForP3 && p2Added) {
        return (
          <button
            onClick={addP3Case0}
            disabled={animatingThreads}
            className="flex items-center gap-2 px-4 py-2 bg-yellow-600 hover:bg-yellow-700 rounded-lg font-bold transition disabled:opacity-50 text-sm"
          >
            <Plus size={16} />
            Add P3 (2 threads)
          </button>
        );
      }
    }
    
    // Case 1 (Perfect World): Add P1 button
    if (currentCase === 1 && casePhase === 'waiting' && waitingForP1) {
      return (
        <button
          onClick={addP1Case1}
          disabled={animatingThreads}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg font-bold transition disabled:opacity-50 text-sm"
        >
          <Plus size={16} />
          Add Process P1
        </button>
      );
    }
    
    // Case 2: Add P1 then P2
    if (currentCase === 2 && casePhase === 'waiting') {
      if (waitingForP1) {
        return (
          <button
            onClick={addP1Case2}
            disabled={animatingThreads}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg font-bold transition disabled:opacity-50 text-sm"
          >
            <Plus size={16} />
            Add P1 (4 threads → Node 0)
          </button>
        );
      }
      if (waitingForP2 && p1Added) {
        return (
          <button
            onClick={addP2Case2}
            disabled={animatingThreads}
            className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 rounded-lg font-bold transition disabled:opacity-50 text-sm"
          >
            <Plus size={16} />
            Add P2 (4 threads)
          </button>
        );
      }
    }
    
    return null;
  };

  // Case 2 Policy Decision UI
  const renderCase2PolicyDecision = () => {
    if (currentCase !== 2 || !showPolicyDecision) return null;
    
    return (
      <div className="bg-gray-900 border-2 border-purple-500 rounded-lg p-4 mb-4">
        <div className="bg-purple-900/30 rounded-lg p-3 mb-4 text-center">
          <h3 className="text-lg font-bold mb-1">OS Memory Allocation Decision</h3>
          <p className="text-gray-400 text-sm">
            <span className="text-red-400 font-bold">Node 0: FULL</span> | <span className="text-green-400 font-bold">Node 1: IDLE</span>
          </p>
        </div>
        
        <div className="grid md:grid-cols-2 gap-3 mb-4">
          {/* Option A */}
          <div className="bg-gray-800 border-2 border-gray-600 rounded-lg p-3 hover:border-yellow-500 transition cursor-pointer" onClick={chooseFirstTouchPolicy}>
            <h4 className="font-bold text-yellow-400 mb-1 text-sm">OPTION A: First-Touch</h4>
            <div className="text-xs space-y-1 mb-2">
              <div className="text-gray-400">⏳ High queue time</div>
              <div className="text-red-400">❌ 50% CPU utilization</div>
            </div>
            <button className="w-full py-1.5 bg-yellow-600 hover:bg-yellow-700 rounded text-sm font-bold transition">
              Choose A
            </button>
          </div>
          
          {/* Option B */}
          <div className="bg-gray-800 border-2 border-gray-600 rounded-lg p-3 hover:border-green-500 transition cursor-pointer" onClick={chooseImmediatePlacementPolicy}>
            <h4 className="font-bold text-green-400 mb-1 text-sm">OPTION B: Immediate</h4>
            <div className="text-xs space-y-1 mb-2">
              <div className="text-green-400">✅ No queue time</div>
              <div className="text-green-400">✅ 100% CPU utilization</div>
            </div>
            <button className="w-full py-1.5 bg-green-600 hover:bg-green-700 rounded text-sm font-bold transition">
              Choose B
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Case 2 Comparison Table
  const renderCase2ComparisonTable = () => {
    if (currentCase !== 2 || casePhase !== 'result' || !case2SimulationComplete) return null;
    
    return (
      <div className="bg-gray-800 border-2 border-blue-500 rounded-lg p-4 mb-4">
        <h3 className="text-lg font-bold mb-3 text-center">Policy Comparison</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-600">
                <th className="text-left py-2 px-2">Metric</th>
                <th className="text-center py-2 px-2">First-Touch</th>
                <th className="text-center py-2 px-2">Immediate</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-gray-700">
                <td className="py-2 px-2 font-semibold">Queue Time</td>
                <td className="text-center py-2 px-2"><span className="text-yellow-400">High ⏳</span></td>
                <td className="text-center py-2 px-2"><span className="text-green-400">None ✅</span></td>
              </tr>
              <tr className="border-b border-gray-700">
                <td className="py-2 px-2 font-semibold">CPU Usage</td>
                <td className="text-center py-2 px-2"><span className="text-red-400">50% ❌</span></td>
                <td className="text-center py-2 px-2"><span className="text-green-400">100% ✅</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  // Case 5 Topology View
  const renderCase5Topology = () => {
    if (currentCase !== 5 || case5Phase !== 'topology') return null;
    
    return (
      <div className="bg-gray-800 border-2 border-cyan-500 rounded-lg p-4 mb-4">
        <h3 className="text-lg font-bold mb-3 flex items-center gap-2">
          <Server size={20} className="text-cyan-400" />
          NUMA System Topology
        </h3>
        
        <div className="grid grid-cols-2 gap-3 mb-4">
          <div className="bg-blue-900/30 border border-blue-500 rounded-lg p-3">
            <h4 className="font-bold text-blue-400 mb-2 text-sm">Node 0</h4>
            <ul className="text-xs space-y-1">
              <li><strong>Cores:</strong> 0-3 (4)</li>
              <li><strong>RAM:</strong> 100MB</li>
            </ul>
          </div>
          
          <div className="bg-purple-900/30 border border-purple-500 rounded-lg p-3">
            <h4 className="font-bold text-purple-400 mb-2 text-sm">Node 1</h4>
            <ul className="text-xs space-y-1">
              <li><strong>Cores:</strong> 4-7 (4)</li>
              <li><strong>RAM:</strong> 100MB</li>
            </ul>
          </div>
        </div>
        
        <button
          onClick={proceedToP1Case5}
          className="w-full py-2 bg-cyan-600 hover:bg-cyan-700 rounded-lg font-bold transition flex items-center justify-center gap-2 text-sm"
        >
          <Play size={16} />
          Begin Case Study
        </button>
      </div>
    );
  };

  // Case 5 Process Cards
  const renderCase5ProcessCard = () => {
    if (currentCase !== 5) return null;
    
    if (case5Phase === 'p1') {
      return (
        <div className="bg-blue-900/20 border-2 border-blue-500 rounded-lg p-4 mb-4">
          <div className="flex items-start gap-3 mb-3">
            <Database size={24} className="text-blue-400" />
            <div className="flex-1">
              <h4 className="text-lg font-bold text-blue-400">P1 – In-Memory Database</h4>
              <p className="text-gray-400 text-sm">Threads: 2 | Memory: 40MB</p>
            </div>
            <span className="px-2 py-1 bg-blue-600 rounded-full text-xs font-bold">MEMORY</span>
          </div>
          
          <button
            onClick={addP1Case5}
            disabled={animatingThreads}
            className="w-full py-2 bg-blue-600 hover:bg-blue-700 rounded-lg font-bold transition flex items-center justify-center gap-2 disabled:opacity-50 text-sm"
          >
            <Plus size={16} />
            Add P1 (Memory-Intensive)
          </button>
        </div>
      );
    }
    
    if (case5Phase === 'p2') {
      return (
        <div className="bg-green-900/20 border-2 border-green-500 rounded-lg p-4 mb-4">
          <div className="flex items-start gap-3 mb-3">
            <Zap size={24} className="text-green-400" />
            <div className="flex-1">
              <h4 className="text-lg font-bold text-green-400">P2 – Video Encoder</h4>
              <p className="text-gray-400 text-sm">Threads: 4 | Memory: 30MB</p>
            </div>
            <span className="px-2 py-1 bg-green-600 rounded-full text-xs font-bold">CPU</span>
          </div>
          
          <button
            onClick={addP2Case5}
            disabled={animatingThreads}
            className="w-full py-2 bg-green-600 hover:bg-green-700 rounded-lg font-bold transition flex items-center justify-center gap-2 disabled:opacity-50 text-sm"
          >
            <Plus size={16} />
            Add P2 (CPU-Intensive)
          </button>
        </div>
      );
    }
    
    if (case5Phase === 'p3') {
      return (
        <div className="bg-yellow-900/20 border-2 border-yellow-500 rounded-lg p-4 mb-4">
          <div className="flex items-start gap-3 mb-3">
            <Database size={24} className="text-yellow-400" />
            <div className="flex-1">
              <h4 className="text-lg font-bold text-yellow-400">P3 – Analytics Engine</h4>
              <p className="text-gray-400 text-sm">Threads: 3 | Memory: 35MB</p>
            </div>
            <span className="px-2 py-1 bg-yellow-600 rounded-full text-xs font-bold">MEMORY</span>
          </div>
          
          <button
            onClick={addP3Case5}
            disabled={animatingThreads}
            className="w-full py-2 bg-yellow-600 hover:bg-yellow-700 rounded-lg font-bold transition flex items-center justify-center gap-2 disabled:opacity-50 text-sm"
          >
            <Plus size={16} />
            Add P3 (Memory-Intensive)
          </button>
        </div>
      );
    }
    
    return null;
  };

  // Case 5 Global Decision Modal
  const renderCase5Decision = () => {
    if (currentCase !== 5 || !showCase5Decision) return null;
    
    return (
      <div className="bg-purple-900/30 border-2 border-purple-500 rounded-lg p-4 mb-4">
        <h3 className="text-lg font-bold mb-3 text-center">Global NUMA Decision</h3>
        
        <div className="bg-gray-800 rounded-lg p-3 mb-3">
          <h4 className="font-bold mb-2 text-sm">Analysis:</h4>
          <ul className="text-xs space-y-1 text-gray-300">
            <li>• Node 1 has idle core</li>
            <li>• P2 is CPU-intensive and tolerates remote memory</li>
            <li>• P1 and P3 must remain local (memory-intensive)</li>
          </ul>
        </div>
        
        <div className="bg-green-900/30 border border-green-500 rounded-lg p-3 mb-3">
          <h4 className="font-bold text-green-400 mb-1 text-sm">Decision: Move P2 queued threads to Node 1</h4>
          <p className="text-xs text-gray-300">
            CPU-intensive process can tolerate remote access. Will monitor and migrate if needed.
          </p>
        </div>
        
        <button
          onClick={executeCase5Decision}
          className="w-full py-2 bg-green-600 hover:bg-green-700 rounded-lg font-bold transition flex items-center justify-center gap-2 text-sm"
        >
          <ArrowRight size={16} />
          Execute Decision
        </button>
      </div>
    );
  
  
  };
const renderCase5Analysis = () => {
  if (currentCase !== 5 || !showCase5Analysis) return null;

  return (
    <div className="bg-red-900/20 border-2 border-red-500 rounded-lg p-4 mb-4">
      <h3 className="text-lg font-bold mb-2">📊 Migration Analysis</h3>

      <div className="bg-gray-800 rounded-lg p-3 text-sm mb-3">
        <p className="font-semibold mb-2">
          P2 (CPU-Intensive) reached migration threshold
        </p>

        <ul className="space-y-1 text-gray-300 text-xs">
          <li>• Workload: CPU-intensive (90% compute)</li>
          <li>• Remote access penalty: ~90ns</li>
          <li>• Memory access frequency: LOW</li>
          <li>• Performance impact: ~10%</li>
        </ul>
      </div>

      <div className="bg-green-900/30 border border-green-500 rounded-lg p-3 mb-3">
        <h4 className="font-bold text-green-400">❌ Decision: DO NOT MIGRATE</h4>
        <p className="text-xs text-gray-300 mt-1">
          CPU-bound workloads tolerate remote memory.
          Migrating 30MB costs more than the 10% slowdown.
        </p>
      </div>

      <button
        onClick={() => {
          setShowCase5Analysis(false);
          setCase5NoMigration(true);
          case5ObservationCounter.current = 0; // RESET OBSERVATION WINDOW
          setCase5Phase('running'); // ← ADD THIS
          setIsRunning(true);
        }}
        className="w-full py-2 bg-blue-600 hover:bg-blue-700 rounded-lg font-bold transition"
      >
        Continue Simulation
      </button>
    </div>
  );
};


  // Case 5 Result Screen
  const renderCase5Result = () => {
    if (currentCase !== 5 || case5Phase !== 'result' || !resultData) return null;
    
    return (
      <div className="bg-gradient-to-br from-gray-800 to-gray-900 border-2 border-cyan-500 rounded-lg p-4 mb-4">
        <div className="flex items-center gap-2 mb-3">
          <CheckCircle size={24} className="text-cyan-400" />
          <h3 className="text-xl font-bold text-cyan-400">{resultData.title}</h3>
        </div>
        
        <p className="text-sm mb-4">{resultData.summary}</p>
        
        <div className="grid grid-cols-2 gap-2 mb-4">
          {resultData.details.map((detail, i) => (
            <div key={i} className="bg-gray-800 rounded-lg p-2 border border-gray-700">
              <div className={`text-lg font-bold ${detail.color}`}>{detail.value}</div>
              <div className="text-xs text-gray-400">{detail.label}</div>
            </div>
          ))}
        </div>
        
        <div className="bg-cyan-900/30 border border-cyan-500 rounded-lg p-3">
          <h4 className="font-bold text-cyan-400 mb-1 text-sm">Core Message</h4>
          <ul className="text-xs space-y-1 text-gray-300">
            <li>• Memory-intensive workloads are pinned for locality</li>
            <li>• CPU-intensive workloads are flexibly scheduled</li>
            <li>• Migration happens only when benefit exceeds cost</li>
          </ul>
        </div>
      </div>
    );
  };

  // Theory Section Component
  const renderTheoryContent = () => (
    <ScrollArea className="h-[calc(100vh-120px)]">
      <div className="space-y-6 text-sm pr-4">
        {/* Section 0 - UMA */}
        <div className="border-l-4 border-red-500 pl-4">
          <h3 className="text-lg font-bold text-red-400 mb-2">0. UMA – The Old Architecture</h3>
          <ul className="space-y-1 text-gray-300">
            <li>• All CPU cores share <span className="text-red-300 font-semibold">ONE memory controller</span> and <span className="text-red-300 font-semibold">ONE bus</span></li>
            <li>• Many cores access memory → <span className="text-yellow-400">bus bottleneck</span></li>
            <li>• Cores wait in line → high latency, poor scalability</li>
            <li>• Works for 4–8 cores, <span className="text-red-400">breaks at 16+ cores</span></li>
          </ul>
        </div>

        {/* Section 1 - What is NUMA */}
        <div className="border-l-4 border-green-500 pl-4">
          <h3 className="text-lg font-bold text-green-400 mb-2">1. What is NUMA</h3>
          <p className="mb-2 text-gray-300"><span className="text-green-300 font-semibold">NUMA = Non-Uniform Memory Access</span></p>
          <ul className="space-y-1 text-gray-300 mb-3">
            <li>• System divided into <span className="text-green-300 font-semibold">NODES</span> (typically 2–4 nodes)</li>
            <li>• Each node has: <span className="text-cyan-300">CPU cores</span> + <span className="text-yellow-300">Local RAM</span> + <span className="text-purple-300">Memory controller</span></li>
            <li>• Access time depends on <span className="text-green-300 font-semibold">WHERE</span> the memory is</li>
          </ul>
          <div className="bg-gray-700 rounded p-3 font-mono text-xs">
            <div className="text-green-300">Node 0 → Cores + RAM</div>
            <div className="text-blue-300">Node 1 → Cores + RAM</div>
            <div className="text-gray-400">Interconnect bridge between nodes</div>
          </div>
        </div>

        {/* Section 2 - Local vs Remote */}
        <div className="border-l-4 border-blue-500 pl-4">
          <h3 className="text-lg font-bold text-blue-400 mb-2">2. Local vs Remote Memory</h3>
          <div className="grid grid-cols-2 gap-4 mb-3">
            <div className="bg-green-900/30 rounded p-3 border border-green-600">
              <div className="font-bold text-green-400 mb-1">LOCAL ACCESS</div>
              <ul className="text-xs space-y-1">
                <li>• <span className="text-green-300">~10ns</span> latency</li>
                <li>• Core → Cache → Local memory</li>
                <li>• <span className="text-green-400 font-bold">FAST ✓</span></li>
              </ul>
            </div>
            <div className="bg-red-900/30 rounded p-3 border border-red-600">
              <div className="font-bold text-red-400 mb-1">REMOTE ACCESS</div>
              <ul className="text-xs space-y-1">
                <li>• <span className="text-red-300">~100ns</span> latency (10x slower)</li>
                <li>• Core → Cache → Bridge → Other node RAM</li>
                <li>• <span className="text-red-400 font-bold">SLOW ✗</span></li>
              </ul>
            </div>
          </div>
          <div className="bg-gray-700 rounded p-2 text-xs">
            <div className="font-semibold mb-1">Slowdown Impact:</div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div><span className="text-yellow-300">10% remote</span> → 5–10% slower</div>
              <div><span className="text-orange-300">50% remote</span> → 50–100% slower</div>
              <div><span className="text-red-300">90% remote</span> → 5–10x slower</div>
            </div>
          </div>
        </div>

        {/* Section 3 - Why OS Must Be NUMA-Aware */}
        <div className="border-l-4 border-yellow-500 pl-4">
          <h3 className="text-lg font-bold text-yellow-400 mb-2">3. Why OS Must Be NUMA-Aware</h3>
          <p className="mb-2 text-gray-300">OS handles:</p>
          <ul className="space-y-1 text-gray-300 mb-3">
            <li>• <span className="text-cyan-300">Memory allocation</span> — where to place data</li>
            <li>• <span className="text-green-300">Thread scheduling</span> — where to run threads</li>
            <li>• <span className="text-yellow-300">Load balancing</span> — distribute work evenly</li>
            <li>• <span className="text-purple-300">Page migration</span> — move data when needed</li>
          </ul>
          <div className="bg-red-900/30 border border-red-600 rounded p-2 text-xs">
            <span className="text-red-400 font-bold">Without intelligence</span> → random placement → high remote access → <span className="text-red-300">poor performance</span>
          </div>
        </div>

        {/* Section 4 - CPU vs Memory Intensive */}
        <div className="border-l-4 border-purple-500 pl-4">
          <h3 className="text-lg font-bold text-purple-400 mb-2">4. CPU vs Memory Intensive</h3>
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-purple-900/30 rounded p-3 border border-purple-600">
              <div className="font-bold text-purple-400 mb-2">MEMORY-INTENSIVE</div>
              <ul className="text-xs space-y-1">
                <li>• 80% memory access</li>
                <li>• Databases, analytics</li>
                <li>• <span className="text-red-300">Very latency sensitive</span></li>
                <li>• <span className="text-green-300 font-bold">Must keep local</span></li>
              </ul>
            </div>
            <div className="bg-cyan-900/30 rounded p-3 border border-cyan-600">
              <div className="font-bold text-cyan-400 mb-2">CPU-INTENSIVE</div>
              <ul className="text-xs space-y-1">
                <li>• 80% computing</li>
                <li>• Encoding, compression, crypto</li>
                <li>• <span className="text-green-300">Low latency sensitivity</span></li>
                <li>• <span className="text-yellow-300 font-bold">Can migrate</span></li>
              </ul>
            </div>
          </div>
        </div>

        {/* Section 5 - NUMA Policies */}
        <div className="border-l-4 border-orange-500 pl-4">
          <h3 className="text-lg font-bold text-orange-400 mb-2">5. NUMA Policies</h3>
          <div className="space-y-2">
            <div className="bg-gray-700 rounded p-2">
              <span className="text-orange-300 font-semibold">First-Touch:</span>
              <span className="text-gray-300 text-xs ml-2">Allocate where first accessed. Never migrate.</span>
            </div>
            <div className="bg-gray-700 rounded p-2">
              <span className="text-blue-300 font-semibold">Immediate Placement:</span>
              <span className="text-gray-300 text-xs ml-2">Spread processes across nodes for balance.</span>
            </div>
            <div className="bg-gray-700 rounded p-2">
              <span className="text-yellow-300 font-semibold">Throughput-First:</span>
              <span className="text-gray-300 text-xs ml-2">Run anywhere. No migration.</span>
            </div>
            <div className="bg-gray-700 rounded p-2">
              <span className="text-green-300 font-semibold">Adaptive (Auto-NUMA):</span>
              <span className="text-gray-300 text-xs ml-2">Monitor access. Migrate if beneficial.</span>
            </div>
            <div className="bg-gray-700 rounded p-2">
              <span className="text-purple-300 font-semibold">Workload-Aware:</span>
              <span className="text-gray-300 text-xs ml-2">Memory apps pinned. CPU apps flexible.</span>
            </div>
          </div>
        </div>

        {/* Section 6 - Page Migration */}
        <div className="border-l-4 border-pink-500 pl-4">
          <h3 className="text-lg font-bold text-pink-400 mb-2">6. Page Migration</h3>
          <p className="text-gray-300 mb-2">OS moves pages between nodes when beneficial.</p>
          <div className="bg-gray-700 rounded p-3 text-xs mb-2">
            <div className="font-semibold text-pink-300 mb-1">Decision Formula:</div>
            <div className="text-gray-300">Migration cost vs. future latency savings</div>
          </div>
          <div className="space-y-1 text-xs text-gray-300">
            <div>1. Mark pages for tracking</div>
            <div>2. Monitor access patterns</div>
            <div>3. Migrate if remote access is high</div>
            <div>4. Keep threads near their memory</div>
          </div>
        </div>

        {/* Section 7 - Linux NUMA Commands */}
        <div className="border-l-4 border-cyan-500 pl-4">
          <h3 className="text-lg font-bold text-cyan-400 mb-2">7. Linux NUMA Commands</h3>
          
          <div className="mb-3">
            <div className="font-semibold text-cyan-300 text-xs mb-1">Topology:</div>
            <div className="bg-gray-900 rounded p-2 font-mono text-xs space-y-1">
              <div><code className="text-green-300">numactl --hardware</code></div>
              <div><code className="text-green-300">lscpu | grep NUMA</code></div>
              <div><code className="text-green-300">lstopo</code></div>
            </div>
          </div>

          <div className="mb-3">
            <div className="font-semibold text-cyan-300 text-xs mb-1">Monitoring:</div>
            <div className="bg-gray-900 rounded p-2 font-mono text-xs space-y-1">
              <div><code className="text-yellow-300">numastat</code></div>
              <div><code className="text-yellow-300">numastat -p PID</code></div>
              <div><code className="text-yellow-300">/proc/PID/numa_maps</code></div>
            </div>
          </div>

          <div className="mb-3">
            <div className="font-semibold text-cyan-300 text-xs mb-1">Control:</div>
            <div className="bg-gray-900 rounded p-2 font-mono text-xs space-y-1">
              <div><code className="text-orange-300">numactl --cpunodebind --membind</code></div>
              <div><code className="text-orange-300">numactl --interleave</code></div>
              <div><code className="text-orange-300">numactl --preferred</code></div>
              <div><code className="text-orange-300">taskset</code></div>
            </div>
          </div>

          <div>
            <div className="font-semibold text-cyan-300 text-xs mb-1">Migration:</div>
            <div className="bg-gray-900 rounded p-2 font-mono text-xs space-y-1">
              <div><code className="text-purple-300">migrate_pages</code></div>
              <div><code className="text-purple-300">/proc/sys/kernel/numa_balancing</code> <span className="text-gray-500">← Auto-NUMA toggle</span></div>
            </div>
          </div>
        </div>
      </div>
    </ScrollArea>
  );

  return (
    <div className="min-h-screen bg-gray-900 text-white flex flex-col">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 bg-gray-900 border-b border-gray-700">
        <div className="max-w-7xl mx-auto px-4 py-3">
          {/* Top row: Title and buttons */}
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <Cpu size={28} className="text-blue-400" />
              <div>
                <h1 className="text-xl font-bold">NUMA Scheduler Simulator</h1>
                <p className="text-xs text-gray-400 hidden sm:block">Interactive NUMA scheduling demonstration</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Sheet>
                <SheetTrigger asChild>
                  <button className="flex items-center gap-2 px-3 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg transition text-sm">
                    <BookOpen size={16} />
                    <span className="hidden sm:inline">Theory</span>
                  </button>
                </SheetTrigger>
                <SheetContent side="left" className="w-[400px] sm:w-[540px] bg-gray-900 border-gray-700">
                  <SheetHeader>
                    <SheetTitle className="text-white flex items-center gap-2">
                      <BookOpen size={20} />
                      NUMA Theory Guide
                    </SheetTitle>
                  </SheetHeader>
                  <div className="mt-4">
                    {renderTheoryContent()}
                  </div>
                </SheetContent>
              </Sheet>
              <CCodeViewer />
            </div>
          </div>
          
          {/* Case Navigation Tabs */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => { resetCase(); setCurrentCase(Math.max(0, currentCase - 1)); }}
              disabled={currentCase === 0}
              className="p-1.5 bg-gray-700 hover:bg-gray-600 rounded transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ChevronLeft size={16} />
            </button>
            
            <div className="flex-1 overflow-x-auto">
              <Tabs value={currentCase.toString()} onValueChange={(v) => { resetCase(); setCurrentCase(parseInt(v)); }}>
                <TabsList className="w-full flex justify-start bg-gray-800">
                  {cases.map((c, i) => (
                    <TabsTrigger 
                      key={i} 
                      value={i.toString()} 
                      className="flex-shrink-0 text-xs data-[state=active]:bg-blue-600 data-[state=active]:text-white"
                    >
                      {c.shortTitle}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
            
            <button
              onClick={() => { resetCase(); setCurrentCase(Math.min(cases.length - 1, currentCase + 1)); }}
              disabled={currentCase === cases.length - 1}
              className="p-1.5 bg-gray-700 hover:bg-gray-600 rounded transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content - Two Column Layout */}
      <main className="flex-1 max-w-7xl mx-auto px-4 py-4 w-full">
        <div className="grid lg:grid-cols-5 gap-4">
          {/* Left Column - Visualizations (3/5) */}
          <div className="lg:col-span-3 space-y-4">
            {/* Case 2 Policy Decision */}
            {renderCase2PolicyDecision()}

            {/* Case 5 Panels */}
            {renderCase5Topology()}
            {renderCase5ProcessCard()}
            {renderCase5Decision()}
            {renderCase5Analysis()}

            {/* UMA Architecture (Case 0) */}
            {cases[currentCase].isUMA && (
              <div className="bg-gray-800 rounded-lg p-4 border-2 border-red-600">
                <h2 className="text-lg font-bold mb-3 text-red-400 flex items-center gap-2">
                  <AlertTriangle size={20} />
                  UMA Architecture (Single Shared Bus)
                </h2>
                
                {/* Shared Memory */}
                <div className="mb-4">
                  <h3 className="text-xs font-semibold mb-2 flex items-center gap-2">
                    <Database size={14} />
                    Shared Memory Bank
                  </h3>
                  <div className="w-full h-12 bg-gray-700 rounded-lg border-2 border-yellow-500 overflow-hidden flex relative">
                    {umaMemory.map((mem, i) => (
                      <div
                        key={i}
                        className="h-full flex items-center justify-center text-xs font-bold transition-all duration-500"
                        style={{
                          width: `${(mem.size / 100) * 100}%`,
                          backgroundColor: mem.color,
                          opacity: 0.8
                        }}
                      >
                        P{mem.processId} ({mem.size}MB)
                      </div>
                    ))}
                    {umaMemory.length === 0 && (
                      <div className="w-full h-full flex items-center justify-center text-gray-500 text-xs">
                        Empty — Add processes
                      </div>
                    )}
                  </div>
                </div>
                
                {/* Shared Bus */}
                <div className={`mb-4 p-3 rounded-lg border-2 ${busOverloaded ? 'border-red-500 bg-red-900/30 animate-pulse' : 'border-yellow-500 bg-yellow-900/20'}`}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold flex items-center gap-2 text-sm">
                      <span className="text-xl">🚌</span> Memory Bus
                      {busOverloaded && <span className="text-red-400 text-xs">(CONGESTED!)</span>}
                    </span>
                    <span className="text-xs">Util: {umaStats.busUtilization.toFixed(0)}%</span>
                  </div>
                  <div className="w-full h-3 bg-gray-700 rounded-full overflow-hidden">
                    <div 
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${umaStats.busUtilization}%`,
                        backgroundColor: umaStats.busUtilization > 80 ? '#ef4444' : umaStats.busUtilization > 50 ? '#f59e0b' : '#10b981'
                      }}
                    />
                  </div>
                </div>
                
                {/* UMA Cores */}
                <div className="mb-4">
                  <h3 className="text-xs font-semibold mb-2 flex items-center gap-2">
                    <Cpu size={14} />
                    CPU Cores (All share bus)
                  </h3>
                  <div className="grid grid-cols-4 gap-2">
                    {umaCores.map((thread, i) => {
                      const isBlocked = coreBlocked[i];
                      return (
                        <div 
                          key={i}
                          className={`h-16 border-2 rounded-lg flex flex-col items-center justify-center text-xs font-bold transition-all duration-300 ${
                            thread 
                              ? isBlocked 
                                ? 'border-red-500 bg-red-900/30 animate-pulse'
                                : 'border-gray-600 bg-opacity-20' 
                              : 'border-dashed border-gray-600 bg-gray-800'
                          }`}
                          style={thread && !isBlocked ? { 
                            backgroundColor: thread.color + '33', 
                            borderColor: thread.color 
                          } : {}}
                        >
                          {thread ? (
                            <>
                              <div>{thread.name}</div>
                              <div className="text-[10px] opacity-70">P{thread.processId}</div>
                              {isBlocked && <div className="text-red-400 text-[10px]">WAITING</div>}
                            </>
                          ) : 'IDLE'}
                        </div>
                      );
                    })}
                  </div>
                </div>
                
                {/* Bus Queue */}
                {busQueue.length > 0 && (
                  <div className="bg-red-900/20 border border-red-500 rounded-lg p-3">
                    <h4 className="font-semibold text-red-400 text-xs mb-2">Bus Queue ({busQueue.length} waiting)</h4>
                    <div className="flex gap-1 flex-wrap">
                      {busQueue.map((req, i) => (
                        <div 
                          key={i}
                          className="px-2 py-1 rounded text-[10px] font-bold"
                          style={{ backgroundColor: req.color, color: 'white' }}
                        >
                          {req.threadId.split('-')[0]}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* NUMA Architecture (Cases 1-5) */}
            {!cases[currentCase].isUMA && !(currentCase === 5 && case5Phase === 'topology') && (
              <div className="bg-gray-800 rounded-lg p-4">
                <h2 className="text-lg font-bold mb-3 flex items-center gap-2">
                  <Cpu size={20} className="text-blue-400" />
                  NUMA Architecture
                </h2>
                
                <div className="grid md:grid-cols-2 gap-4">
                  {/* Node 0 */}
                  <div className="bg-blue-900/20 border-2 border-blue-500 rounded-lg p-3">
                    <h3 className="text-sm font-bold mb-2 text-blue-400">Node 0</h3>
                    <div className="mb-3">
                      <div className="text-xs text-gray-400 mb-1">Cores</div>
                      <div className="grid grid-cols-4 gap-1">
                        {cores.node0.map((thread, i) => renderCore(thread, 'node0', i))}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-gray-400 mb-1">Memory Bank</div>
                      {renderMemoryBank('node0')}
                    </div>
                  </div>
                  
                  {/* Node 1 */}
                  <div className="bg-purple-900/20 border-2 border-purple-500 rounded-lg p-3">
                    <h3 className="text-sm font-bold mb-2 text-purple-400">Node 1</h3>
                    <div className="mb-3">
                      <div className="text-xs text-gray-400 mb-1">Cores</div>
                      <div className="grid grid-cols-4 gap-1">
                        {cores.node1.map((thread, i) => renderCore(thread, 'node1', i))}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-gray-400 mb-1">Memory Bank</div>
                      {renderMemoryBank('node1')}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Wait Queue */}
            {queue.length > 0 && (
              <div className="bg-yellow-900/20 border-2 border-yellow-500 rounded-lg p-3">
                <h3 className="text-sm font-bold mb-2 flex items-center gap-2">
                  <AlertTriangle size={16} className="text-yellow-400" />
                  Wait Queue ({queue.length} threads blocked)
                </h3>
                <div className="flex gap-2 flex-wrap">
                  {queue.map((thread, i) => (
                    <div
                      key={i}
                      className="px-3 py-2 rounded border-2 font-bold text-xs transition-all duration-300"
                      style={{ 
                        borderColor: thread.color, 
                        backgroundColor: thread.color + '22',
                        color: thread.color
                      }}
                    >
                      {thread.name} (P{thread.processId})
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Run Queue */}
            {runQueue.length > 0 && (
              <div className="bg-blue-900/20 border-2 border-blue-500 rounded-lg p-3">
                <h3 className="text-sm font-bold mb-2 flex items-center gap-2">
                  <RefreshCw size={16} className="text-blue-400" />
                  Run Queue ({runQueue.length} threads time-slicing)
                </h3>
                <div className="flex gap-2 flex-wrap">
                  {runQueue.map((thread, i) => (
                    <div
                      key={i}
                      className="px-3 py-2 rounded border-2 font-bold text-xs"
                      style={{ 
                        borderColor: thread.color, 
                        backgroundColor: thread.color + '22',
                        color: thread.color
                      }}
                    >
                      {thread.name} (P{thread.processId})
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Decision Panel (Case 3) */}
            {currentCase === 3 && showDecision && (
              <div className="bg-purple-900/20 border-2 border-purple-500 rounded-lg p-4 text-center">
                <h3 className="text-lg font-bold mb-3">OS Scheduler Decision</h3>
                <p className="mb-3 text-sm">Node 0 is full. Node 1 is idle. What should the OS do?</p>
                <button
                  onClick={moveThreadsToNode1Case3}
                  disabled={animatingThreads}
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-700 rounded-lg font-bold transition flex items-center gap-2 mx-auto disabled:opacity-50 text-sm"
                >
                  <ArrowRight size={16} />
                  Move to Node 1
                </button>
              </div>
            )}

            {/* Migration Animation */}
            {migrationInProgress && (
              <div className="bg-yellow-900/20 border-2 border-yellow-500 rounded-lg p-4">
                <h3 className="text-lg font-bold mb-2 flex items-center gap-2">
                  <AlertTriangle size={18} />
                  Page Migration in Progress
                </h3>
                <div className="w-full h-4 bg-gray-700 rounded-full overflow-hidden mb-2">
                  <div
                    className="h-full bg-yellow-500 transition-all duration-200 flex items-center justify-center text-xs font-bold"
                    style={{ width: `${migrationProgress}%` }}
                  >
                    {migrationProgress > 10 && `${migrationProgress}%`}
                  </div>
                </div>
                <p className="text-xs text-gray-400">
                  Migrating memory to improve locality (10ns vs 100ns)
                </p>
              </div>
            )}

            {/* Bridge */}
            {currentCase !== 0 && !(currentCase === 5 && case5Phase === 'topology') && (
              <div className="bg-gray-800 rounded-lg p-3">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-semibold text-sm">NUMA Interconnect Bridge</span>
                  <span className="text-xs text-gray-400">Traffic: {bridgeTraffic.toFixed(0)}%</span>
                </div>
                <div className="w-full h-4 bg-gray-700 rounded-full overflow-hidden relative">
                  <div
                    className="h-full transition-all duration-300 flex items-center justify-center text-[10px] font-bold"
                    style={{
                      width: `${bridgeTraffic}%`,
                      backgroundColor: bridgeTraffic > 60 ? '#ef4444' : bridgeTraffic > 30 ? '#f59e0b' : '#10b981'
                    }}
                  >
                    {bridgeTraffic > 15 && 'Remote Traffic'}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Column - Info Panel (2/5) */}
          <div className="lg:col-span-2 space-y-4">
            {/* Case Title & Description */}
            <div className="bg-gray-800 rounded-lg p-4">
              <h2 className="text-lg font-bold mb-1">{cases[currentCase].title}</h2>
              <p className="text-sm text-gray-400">{cases[currentCase].subtitle}</p>
            </div>

            {/* Explanation */}
            <div className="bg-blue-900/30 border-2 border-blue-600 rounded-lg p-4">
              <p className="text-sm">{getExplanationText()}</p>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-green-900/30 border-2 border-green-600 rounded-lg p-3">
                <div className="text-2xl font-bold text-green-400">{stats.localAccess}</div>
                <div className="text-xs text-gray-400">Local Access (10ns)</div>
              </div>
              <div className="bg-red-900/30 border-2 border-red-600 rounded-lg p-3">
                <div className="text-2xl font-bold text-red-400">{stats.remoteAccess}</div>
                <div className="text-xs text-gray-400">Remote Access (100ns)</div>
              </div>
              <div className="bg-blue-900/30 border-2 border-blue-600 rounded-lg p-3">
                <div className="text-2xl font-bold text-blue-400">{localAccessPercent}%</div>
                <div className="text-xs text-gray-400">Locality Rate</div>
              </div>
              <div className="bg-purple-900/30 border-2 border-purple-600 rounded-lg p-3">
                <div className="text-2xl font-bold text-purple-400">{stats.avgLatency.toFixed(1)}ns</div>
                <div className="text-xs text-gray-400">Avg Latency</div>
              </div>
            </div>

            {/* Result Screen */}
            {casePhase === 'result' && resultData && currentCase !== 5 && (
              <div className="bg-gradient-to-br from-gray-800 to-gray-900 border-2 border-green-500 rounded-lg p-4">
                <div className="flex items-center gap-2 mb-3">
                  <CheckCircle size={24} className="text-green-400" />
                  <h3 className="text-lg font-bold text-green-400">{resultData.title}</h3>
                </div>
                <p className="text-sm mb-4">{resultData.summary}</p>
                
                <div className="grid grid-cols-2 gap-2 mb-4">
                  {resultData.details.map((detail, i) => (
                    <div key={i} className="bg-gray-800 rounded-lg p-2 border border-gray-700">
                      <div className={`text-lg font-bold ${detail.color}`}>{detail.value}</div>
                      <div className="text-xs text-gray-400">{detail.label}</div>
                    </div>
                  ))}
                </div>
                
                <div className="bg-gray-800 rounded-lg p-3 border-l-4 border-blue-500">
                  <div className="font-bold mb-1 text-sm">💡 Key Insight</div>
                  <p className="text-xs text-gray-300">{resultData.conclusion}</p>
                </div>
              </div>
            )}

            {/* Case 5 Result Screen */}
            {renderCase5Result()}

            {/* Case 2 Comparison Table */}
            {renderCase2ComparisonTable()}

            {/* Collapsible System Model Table */}
            <Collapsible open={showSystemModel} onOpenChange={setShowSystemModel}>
              <CollapsibleTrigger asChild>
                <button className="w-full flex items-center justify-between bg-gray-800 rounded-lg p-3 hover:bg-gray-700 transition">
                  <span className="font-bold flex items-center gap-2 text-sm">
                    <Table size={16} />
                    System Model ({processes.length} processes)
                  </span>
                  {showSystemModel ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="bg-gray-800 rounded-b-lg p-3 -mt-1 border-t border-gray-700 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-gray-600">
                        <th className="text-left py-2 px-2">Process</th>
                        <th className="text-left py-2 px-2">Type</th>
                        <th className="text-left py-2 px-2">Memory</th>
                        <th className="text-left py-2 px-2">Node</th>
                      </tr>
                    </thead>
                    <tbody>
                      {processes.map(p => (
                        <tr key={p.id} className="border-b border-gray-700">
                          <td className="py-2 px-2 font-bold" style={{ color: p.color }}>
                            {p.name}
                            {p.label && <span className="text-gray-400 text-[10px] ml-1">({p.label})</span>}
                          </td>
                          <td className="py-2 px-2">
                            {p.type === 'memory-heavy' ? (
                              <span className="px-1.5 py-0.5 bg-blue-900 text-blue-300 rounded text-[10px]">Mem</span>
                            ) : p.type === 'cpu-heavy' ? (
                              <span className="px-1.5 py-0.5 bg-green-900 text-green-300 rounded text-[10px]">CPU</span>
                            ) : (
                              <span className="text-gray-400">—</span>
                            )}
                          </td>
                          <td className="py-2 px-2">{p.memorySize} MB</td>
                          <td className="py-2 px-2">{p.allocatedNode}</td>
                        </tr>
                      ))}
                      {processes.length === 0 && (
                        <tr>
                          <td colSpan={4} className="py-3 text-center text-gray-500">
                            No processes yet
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CollapsibleContent>
            </Collapsible>

            {/* Legend */}
            <div className="bg-gray-800 rounded-lg p-3">
              <h3 className="font-bold mb-2 text-sm">Legend</h3>
              <div className="flex flex-wrap gap-3 text-xs">
                <div className="flex items-center gap-1">
                  <div className="w-3 h-3 bg-green-400 rounded"></div>
                  <span>Local (10ns)</span>
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-3 h-3 bg-red-400 rounded"></div>
                  <span>Remote (100ns)</span>
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-3 h-3 bg-blue-500 rounded"></div>
                  <span>P1</span>
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-3 h-3 bg-green-500 rounded"></div>
                  <span>P2</span>
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-3 h-3 bg-yellow-500 rounded"></div>
                  <span>P3</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Sticky Controls */}
      <footer className="sticky bottom-0 z-30 bg-gray-900 border-t border-gray-700">
        <div className="max-w-7xl mx-auto px-4 py-3">
          <div className="flex flex-wrap gap-3 items-center justify-center">
            {casePhase === 'intro' && currentCase !== 5 && (
              <button
                onClick={() => {
                  if (currentCase === 3) setupCase3();
                  else if (currentCase === 4) setupCase4();
                  else beginCaseStudy();
                }}
                className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 rounded-lg font-bold transition text-sm"
              >
                <Play size={16} />
                Begin Case Study
              </button>
            )}
            
            {renderInteractiveButtons()}
            
            {/* Case 5 specific controls */}
            {currentCase === 5 && case5Phase === 'running' && !migrationInProgress && !showCase5Decision && (
              <>
                <button
                  onClick={() => {
                    if (isRunning) {
                      setIsRunning(false);
                    } else {
                      startCase5Simulation();
                    }
                  }}
                  className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg font-bold transition text-sm"
                >
                  {isRunning ? <Pause size={16} /> : <Play size={16} />}
                  {isRunning ? 'Pause' : 'Start'}
                </button>
                
                <button
                  onClick={resetCase}
                  className="flex items-center gap-2 px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg font-bold transition text-sm"
                >
                  <RotateCcw size={16} />
                  Reset
                </button>
              </>
            )}
            
            {(casePhase === 'decision' || casePhase === 'running') && !showDecision && !showPolicyDecision && !migrationInProgress && !animatingThreads && currentCase !== 5 && (
              <>
                <button
                  onClick={() => {
                    if (isRunning) {
                      setIsRunning(false);
                    } else {
                      startSimulation();
                    }
                  }}
                  className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg font-bold transition text-sm"
                >
                  {isRunning ? <Pause size={16} /> : <Play size={16} />}
                  {isRunning ? 'Pause' : casePhase === 'decision' ? 'Start Simulation' : 'Resume'}
                </button>
                
                <button
                  onClick={resetCase}
                  className="flex items-center gap-2 px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg font-bold transition text-sm"
                >
                  <RotateCcw size={16} />
                  Reset
                </button>

                {casePhase === 'running' &&
currentCase !== 3 &&
currentCase !== 4 &&
currentCase !== 5
&& (
                  <button
                    onClick={showResultScreen}
                    className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 rounded-lg font-bold transition text-sm"
                  >
                    <CheckCircle size={16} />
                    View Result
                  </button>
                )}
              </>
            )}
            
            {/* Case 2: Try Other Policy / Next Case buttons */}
            {currentCase === 2 && casePhase === 'result' && case2SimulationComplete && (
              <>
                <button
                  onClick={tryOtherPolicy}
                  className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 rounded-lg font-bold transition text-sm"
                >
                  <RefreshCw size={16} />
                  Try Other Policy
                </button>
                <button
                  onClick={() => { resetCase(); setCurrentCase(3); }}
                  className="flex items-center gap-2 px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg font-bold transition text-sm"
                >
                  Next Case
                  <ChevronRight size={16} />
                </button>
              </>
            )}
            
            {casePhase === 'result' && currentCase !== 2 && (
              <>
                <button
                  onClick={resetCase}
                  className="flex items-center gap-2 px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-lg font-bold transition text-sm"
                >
                  <RotateCcw size={16} />
                  Restart
                </button>
                {currentCase < cases.length - 1 && (
                  <button
                    onClick={() => { resetCase(); setCurrentCase(currentCase + 1); }}
                    className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg font-bold transition text-sm"
                  >
                    Next Case
                    <ChevronRight size={16} />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
};

export default NumaSimulator;
