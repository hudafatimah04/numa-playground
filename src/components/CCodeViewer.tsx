import React, { useState } from 'react';
import { X, Copy, Check, Code2 } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';

const NUMA_C_CODE = `#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#define NUMA_NODES 2
#define CORES_PER_NODE 4
#define TOTAL_CORES 8
#define MAX_PROCESSES 10
#define MAX_THREADS 8
#define LOCAL_LATENCY 10
#define REMOTE_LATENCY 100
#define MIGRATION_THRESHOLD 30
#define MEMORY_BANK_SIZE 100

typedef enum { READY, RUNNING, WAITING } ThreadState;
typedef enum { NORMAL, CPU_INTENSIVE, MEMORY_INTENSIVE } ProcessType;

typedef struct {
    int id;
    int process_id;
    int core;
    int node;
    int local;
    int remote;
    ThreadState state;
} Thread;

typedef struct {
    int id;
    char name[10];
    int threads;
    Thread t[MAX_THREADS];
    int memory;
    int mem_node;
    ProcessType type;
} Process;

typedef struct {
    int used;
    int free;
} Memory;

typedef struct {
    int node;
    Thread* running;
} Core;

typedef struct {
    Process p[MAX_PROCESSES];
    int pc;
    Core cores[TOTAL_CORES];
    Memory mem[NUMA_NODES];
    int local;
    int remote;
} System;

/* ---------- CORE FUNCTIONS ---------- */

void init(System* s){
    s->pc = 0;
    s->local = 0;
    s->remote = 0;

    for(int i=0;i<TOTAL_CORES;i++){
        s->cores[i].node = i/4;
        s->cores[i].running = NULL;
    }

    for(int i=0;i<2;i++){
        s->mem[i].used = 0;
        s->mem[i].free = MEMORY_BANK_SIZE;
    }
}

Process* create(System* s,char* name,int th,int mem,ProcessType type){
    Process* p = &s->p[s->pc++];
    p->id = s->pc;
    strcpy(p->name,name);
    p->threads = th;
    p->memory = mem;
    p->type = type;

    int node = (s->mem[0].free >= s->mem[1].free)?0:1;
    p->mem_node = node;
    s->mem[node].used += mem;
    s->mem[node].free -= mem;

    for(int i=0;i<th;i++){
        p->t[i].id = i;
        p->t[i].process_id = p->id;
        p->t[i].state = READY;
        p->t[i].local = 0;
        p->t[i].remote = 0;
        p->t[i].node = -1;
        p->t[i].core = -1;
    }

    printf("Process %s created (%d threads, %dMB on Node %d)\n",
           name,th,mem,node);
    return p;
}

int free_core(System* s,int node){
    for(int i=node*4;i<node*4+4;i++)
        if(!s->cores[i].running) return i;
    for(int i=0;i<TOTAL_CORES;i++)
        if(!s->cores[i].running) return i;
    return -1;
}

void schedule(System* s,Process* p){
    for(int i=0;i<p->threads;i++){
        int c = free_core(s,p->mem_node);
        if(c!=-1){
            s->cores[c].running=&p->t[i];
            p->t[i].core=c;
            p->t[i].node=s->cores[c].node;
            p->t[i].state=RUNNING;
        } else {
            p->t[i].state=WAITING;
        }
    }
}

void simulate(System* s,int steps){
    for(int t=0;t<steps;t++){
        for(int i=0;i<TOTAL_CORES;i++){
            if(s->cores[i].running){
                Thread* th=s->cores[i].running;
                Process* p=&s->p[th->process_id-1];
                if(th->node==p->mem_node){
                    th->local++; s->local++;
                } else {
                    th->remote++; s->remote++;
                }
            }
        }
    }
}

void migrate(System* s){
    for(int i=0;i<s->pc;i++){
        Process* p=&s->p[i];
        int r=0;
        for(int j=0;j<p->threads;j++) r+=p->t[j].remote;

        if(r>MIGRATION_THRESHOLD && p->type==CPU_INTENSIVE){
            int n0=0,n1=0;
            for(int j=0;j<p->threads;j++){
                if(p->t[j].node==0) n0++;
                else n1++;
            }
            int target=(n1>n0)?1:0;
            if(target!=p->mem_node){
                printf("Migrating %s memory to Node %d\n",p->name,target);
                s->mem[p->mem_node].used-=p->memory;
                s->mem[p->mem_node].free+=p->memory;
                s->mem[target].used+=p->memory;
                s->mem[target].free-=p->memory;
                p->mem_node=target;
            }
        }
    }
}

void print(System* s){
    printf("\nSYSTEM STATE\n");
    for(int n=0;n<2;n++){
        printf("Node %d Memory: %d used %d free\n",n,s->mem[n].used,s->mem[n].free);
        printf("Cores: ");
        for(int i=n*4;i<n*4+4;i++){
            if(s->cores[i].running)
                printf("[T%d-P%d] ",s->cores[i].running->id,s->cores[i].running->process_id);
            else
                printf("[IDLE] ");
        }
        printf("\n");
    }
}

void stats(System* s){
    int tot=s->local+s->remote;
    double loc=(tot)?100.0*s->local/tot:0;
    double lat=(tot)?(s->local*LOCAL_LATENCY+s->remote*REMOTE_LATENCY)/tot:0;
    printf("\nLocal %d Remote %d Locality %.1f%% AvgLatency %.1f ns\n",
           s->local,s->remote,loc,lat);
}

/* ---------- CASES ---------- */

void case1(System*s){
    printf("\nCASE 1\n");
    Process*p1=create(s,"P1",4,50,NORMAL);
    schedule(s,p1);
    print(s);
    simulate(s,100);
    stats(s);
}

void case2(System*s){
    printf("\nCASE 2\n");
    Process*p1=create(s,"P1",4,50,NORMAL);
    schedule(s,p1);
    Process*p2=create(s,"P2",4,50,NORMAL);
    schedule(s,p2);
    print(s);
}

void case3(System*s){
    printf("\nCASE 3\n");
    Process*p1=create(s,"P1",4,50,NORMAL);
    schedule(s,p1);
    Process*p2=create(s,"P2",4,50,NORMAL);
    for(int i=0;i<p2->threads;i++){
        int c=free_core(s,1);
        if(c!=-1){
            s->cores[c].running=&p2->t[i];
            p2->t[i].node=1;
            p2->t[i].core=c;
        }
    }
    print(s);
    simulate(s,100);
    stats(s);
}

void case4(System*s){
    printf("\nCASE 4\n");
    Process*p1=create(s,"P1",4,50,NORMAL);
    schedule(s,p1);
    Process*p2=create(s,"P2",4,50,CPU_INTENSIVE);
    for(int i=0;i<p2->threads;i++){
        int c=free_core(s,1);
        if(c!=-1){
            s->cores[c].running=&p2->t[i];
            p2->t[i].node=1;
            p2->t[i].core=c;
        }
    }
    print(s);
    simulate(s,100);
    migrate(s);
    simulate(s,100);
    stats(s);
}

void case5(System*s){
    printf("\nCASE 5\n");
    Process*p1=create(s,"P1",4,50,NORMAL);
    p1->mem_node=1;
    schedule(s,p1);
    Process*p2=create(s,"P2",4,50,NORMAL);
    p2->mem_node=0;
    schedule(s,p2);
    print(s);
    simulate(s,100);
    stats(s);
}

void case6(System*s){
    printf("\nCASE 6\n");
    Process*p1=create(s,"P1",2,40,MEMORY_INTENSIVE);
    schedule(s,p1);
    Process*p2=create(s,"P2",4,30,CPU_INTENSIVE);
    schedule(s,p2);
    Process*p3=create(s,"P3",3,35,MEMORY_INTENSIVE);
    schedule(s,p3);
    print(s);
    simulate(s,100);
    migrate(s);
    simulate(s,100);
    stats(s);
}

int main(int c,char**v){
    if(c<2){ printf("Usage: ./numa_sim <1-6>\n"); return 0; }
    System s;
    init(&s);
    int x=atoi(v[1]);
    if(x==1)case1(&s);
    if(x==2)case2(&s);
    if(x==3)case3(&s);
    if(x==4)case4(&s);
    if(x==5)case5(&s);
    if(x==6)case6(&s);
    return 0;
}`;

const CCodeViewer: React.FC = () => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(NUMA_C_CODE);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const lines = NUMA_C_CODE.split('\n');

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          variant="outline"
          className="gap-2 border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 hover:text-emerald-300"
        >
          <Code2 className="h-4 w-4" />
          C Implementation
        </Button>
      </SheetTrigger>
      <SheetContent 
        side="right" 
        className="w-full sm:max-w-2xl lg:max-w-4xl border-l border-slate-700 bg-slate-950 p-0"
      >
        <div className="flex h-full flex-col">
          {/* Header */}
          <SheetHeader className="border-b border-slate-800 bg-slate-900/50 px-6 py-4">
            <div className="flex items-center justify-between">
              <div>
                <SheetTitle className="text-lg font-semibold text-emerald-400">
                  NUMA Scheduler – Reference C Implementation
                </SheetTitle>
                <p className="mt-1 text-sm text-slate-400">
                  This C program models NUMA-aware scheduling, memory locality, page migration, and multi-process behavior used in this simulator.
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleCopy}
                className="shrink-0 gap-2 text-slate-400 hover:text-white"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-400" />
                    <span className="text-emerald-400">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    Copy Code
                  </>
                )}
              </Button>
            </div>
          </SheetHeader>

          {/* Educational Note */}
          <div className="border-b border-slate-800 bg-slate-900/30 px-6 py-3">
            <p className="text-xs leading-relaxed text-amber-400/90">
              <strong>Educational Note:</strong> This code represents a simplified kernel-level NUMA scheduler.
              It is not a UI mock — it models real OS decisions such as memory placement, thread scheduling, 
              remote access detection, and migration.
            </p>
          </div>

          {/* Code Area */}
          <ScrollArea className="flex-1">
            <div className="relative">
              <pre className="overflow-x-auto bg-slate-950 p-4 text-sm">
                <code className="block font-mono">
                  {lines.map((line, index) => (
                    <div key={index} className="flex hover:bg-slate-900/50">
                      {/* Line number */}
                      <span className="mr-4 inline-block w-12 flex-shrink-0 select-none text-right text-slate-600">
                        {index + 1}
                      </span>
                      {/* Code line */}
                      <span className="flex-1 whitespace-pre text-slate-300">
                        {highlightSyntax(line)}
                      </span>
                    </div>
                  ))}
                </code>
              </pre>
            </div>
          </ScrollArea>

          {/* Footer */}
          <div className="border-t border-slate-800 bg-slate-900/50 px-6 py-3">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{lines.length} lines • C</span>
              <span>numa_scheduler.c</span>
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
};

// Simple syntax highlighting for C code
function highlightSyntax(line: string): React.ReactNode {
  // Keywords
  const keywords = ['int', 'void', 'char', 'double', 'if', 'else', 'for', 'return', 'typedef', 'struct', 'enum', 'const', 'NULL'];
  const types = ['System', 'Process', 'Thread', 'Memory', 'Core', 'ThreadState', 'ProcessType'];
  const preprocessor = ['#include', '#define'];
  const constants = ['NUMA_NODES', 'CORES_PER_NODE', 'TOTAL_CORES', 'MAX_PROCESSES', 'MAX_THREADS', 'LOCAL_LATENCY', 'REMOTE_LATENCY', 'MIGRATION_THRESHOLD', 'MEMORY_BANK_SIZE', 'READY', 'RUNNING', 'WAITING', 'NORMAL', 'CPU_INTENSIVE', 'MEMORY_INTENSIVE'];

  // Check for comments
  if (line.includes('/*') || line.includes('*/') || line.trim().startsWith('*')) {
    return <span className="text-slate-500">{line}</span>;
  }

  // Check for preprocessor
  if (preprocessor.some(p => line.trim().startsWith(p))) {
    return <span className="text-purple-400">{line}</span>;
  }

  // Check for strings
  if (line.includes('"')) {
    const parts = line.split(/(".*?")/g);
    return (
      <>
        {parts.map((part, i) => 
          part.startsWith('"') ? (
            <span key={i} className="text-amber-400">{part}</span>
          ) : (
            <span key={i}>{highlightTokens(part, keywords, types, constants)}</span>
          )
        )}
      </>
    );
  }

  return highlightTokens(line, keywords, types, constants);
}

function highlightTokens(text: string, keywords: string[], types: string[], constants: string[]): React.ReactNode {
  // Split by word boundaries while keeping delimiters
  const tokens = text.split(/(\b)/);
  
  return (
    <>
      {tokens.map((token, i) => {
        if (keywords.includes(token)) {
          return <span key={i} className="text-blue-400">{token}</span>;
        }
        if (types.includes(token)) {
          return <span key={i} className="text-cyan-400">{token}</span>;
        }
        if (constants.includes(token)) {
          return <span key={i} className="text-orange-400">{token}</span>;
        }
        if (/^\d+$/.test(token)) {
          return <span key={i} className="text-emerald-400">{token}</span>;
        }
        if (/^(init|create|free_core|schedule|simulate|migrate|print|stats|case\d|main|printf|strcpy|atoi)$/.test(token)) {
          return <span key={i} className="text-yellow-400">{token}</span>;
        }
        return <span key={i}>{token}</span>;
      })}
    </>
  );
}

export default CCodeViewer;
